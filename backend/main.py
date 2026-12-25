"""Stockroom API. Integer PKR prices; PostgreSQL is the stock source of truth."""

import hashlib
import hmac
import os
import secrets
import json
from collections import defaultdict
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

import psycopg
from psycopg.rows import dict_row
from fastapi import Depends, FastAPI, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, ConfigDict, field_validator
from migrate import migrate
from events import enqueue


def connect():
    return psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row)


def hash_password(password):
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1)
    return salt.hex() + ":" + digest.hex()


def verify_password(password, encoded):
    salt, digest = encoded.split(":")
    actual = hashlib.scrypt(
        password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1
    )
    return hmac.compare_digest(actual.hex(), digest)


@asynccontextmanager
async def lifespan(app):
    with connect() as conn:
        migrate(conn)
        if not conn.execute(
            "SELECT id FROM users WHERE role='owner' LIMIT 1"
        ).fetchone():
            password = os.environ.get("OWNER_PASSWORD", "")
            if len(password) < 10:
                raise RuntimeError(
                    "Set OWNER_PASSWORD to at least 10 characters for first setup."
                )
            conn.execute(
                "INSERT INTO users(name,email,password_hash,role) VALUES(%s,%s,%s,'owner')",
                (
                    os.environ.get("OWNER_NAME", "Store Owner"),
                    os.environ.get("OWNER_EMAIL", "owner@example.com").strip().lower(),
                    hash_password(password),
                ),
            )
    yield


app = FastAPI(
    title="Stockroom API",
    version="1.0.0",
    lifespan=lifespan,
    root_path="/api",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get(
        "CORS_ORIGINS", "http://localhost:5173,http://localhost:8080"
    ).split(","),
    allow_methods=["GET", "POST", "PUT"],
    allow_headers=["Content-Type", "Authorization", "Idempotency-Key"],
)
bearer = HTTPBearer(auto_error=False)


@app.exception_handler(psycopg.errors.UniqueViolation)
async def unique_error(request, exc):
    return JSONResponse(
        status_code=409, content={"detail": "This email or SKU already exists."}
    )


@app.exception_handler(psycopg.errors.ForeignKeyViolation)
async def reference_error(request, exc):
    return JSONResponse(
        status_code=422, content={"detail": "The supplier or product does not exist."}
    )


def current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
):
    if credentials is None:
        raise HTTPException(401, "Please sign in.")
    token_hash = hashlib.sha256(credentials.credentials.encode()).hexdigest()
    with connect() as conn:
        user = conn.execute(
            "SELECT u.id,u.name,u.email,u.role,u.active FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=%s AND s.expires_at>now() AND u.active=TRUE",
            (token_hash,),
        ).fetchone()
    if not user:
        raise HTTPException(401, "Your session has expired. Please sign in.")
    return user


def owner(user=Depends(current_user)):
    if user["role"] != "owner":
        raise HTTPException(403, "Owner access required.")
    return user


class CleanModel(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)


class Login(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=256)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value):
        value = value.strip().lower()
        if "@" not in value or value.startswith("@") or value.endswith("@"):
            raise ValueError("Enter a valid email address.")
        return value


class Staff(Login):
    name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=10, max_length=256)


class Supplier(CleanModel):
    name: str = Field(min_length=1, max_length=120)
    contact: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=254)
    phone: str = Field(min_length=1, max_length=40)
    category: str = Field(min_length=1, max_length=80)


class Product(CleanModel):
    name: str = Field(min_length=1, max_length=120)
    sku: str = Field(min_length=1, max_length=40)
    category: str = Field(min_length=1, max_length=80)
    price: int = Field(gt=0, le=100_000_000)
    cost: int = Field(ge=0, le=100_000_000)
    stock: int = Field(ge=0, le=1_000_000)
    min: int = Field(ge=0, le=1_000_000)
    supplier: int = Field(gt=0)
    icon: str = Field(default="bag", max_length=30)
    color: str = Field(default="#e5e9e2", pattern=r"^#[0-9a-fA-F]{6}$")


class Line(CleanModel):
    product_id: int = Field(gt=0)
    quantity: int = Field(gt=0, le=100_000, strict=True)


class Sale(CleanModel):
    customer: str = Field(default="Walk-in customer", min_length=1, max_length=120)
    payment: Literal["Cash", "Bank transfer", "Card"] = "Cash"
    items: list[Line] = Field(min_length=1, max_length=100)


class Purchase(CleanModel):
    supplier_id: int = Field(gt=0)
    items: list[Line] = Field(min_length=1, max_length=100)


class Settings(CleanModel):
    business: str = Field(min_length=1, max_length=120)


@app.get("/health")
def health():
    with connect() as conn:
        conn.execute("SELECT 1")
    return {"status": "ok"}


@app.post("/login")
def login(data: Login):
    email = data.email.lower()
    # Persistent email-based throttling, shared across API processes.
    with connect() as conn:
        attempt = conn.execute(
            "INSERT INTO login_attempts(email,attempts) VALUES(%s,1) ON CONFLICT(email) DO UPDATE SET attempts=CASE WHEN login_attempts.window_start<now()-interval '15 minutes' THEN 1 ELSE login_attempts.attempts+1 END, window_start=CASE WHEN login_attempts.window_start<now()-interval '15 minutes' THEN now() ELSE login_attempts.window_start END RETURNING attempts",
            (email,),
        ).fetchone()
        user = conn.execute("SELECT * FROM users WHERE email=%s", (email,)).fetchone()
    if attempt["attempts"] > 10:
        raise HTTPException(429, "Too many attempts. Try again in 15 minutes.")
    if (
        not user
        or not user["active"]
        or not verify_password(data.password, user["password_hash"])
    ):
        raise HTTPException(401, "Incorrect email or password.")
    token = secrets.token_urlsafe(32)
    with connect() as conn:
        conn.execute("DELETE FROM login_attempts WHERE email=%s", (email,))
        conn.execute("DELETE FROM sessions WHERE expires_at < now()")
        conn.execute(
            "INSERT INTO sessions(token_hash,user_id) VALUES(%s,%s)",
            (hashlib.sha256(token.encode()).hexdigest(), user["id"]),
        )
    return {
        "token": token,
        "user": {k: user[k] for k in ("id", "name", "email", "role")},
    }


@app.post("/logout")
def logout(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    user=Depends(current_user),
):
    with connect() as conn:
        conn.execute(
            "DELETE FROM sessions WHERE token_hash=%s",
            (hashlib.sha256(credentials.credentials.encode()).hexdigest(),),
        )
    return {"ok": True}


def read_order(conn, order_id):
    row = conn.execute("SELECT * FROM orders WHERE id=%s", (order_id,)).fetchone()
    row["date"] = row["date"].isoformat()
    row["items"] = conn.execute(
        "SELECT product_id,name,sku,quantity,price FROM order_items WHERE order_id=%s ORDER BY id",
        (order_id,),
    ).fetchall()
    return row


@app.get("/state")
def state(user=Depends(current_user)):
    with connect() as conn:
        # One repeatable-read snapshot keeps order totals and lines consistent.
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        products = conn.execute("SELECT * FROM products ORDER BY id").fetchall()
        order_ids = conn.execute("SELECT id FROM orders ORDER BY id").fetchall()
        orders = [read_order(conn, row["id"]) for row in order_ids]
        team = (
            conn.execute(
                "SELECT id,name,email,role,active FROM users ORDER BY id"
            ).fetchall()
            if user["role"] == "owner"
            else [user]
        )
        suppliers = (
            conn.execute("SELECT * FROM suppliers ORDER BY id").fetchall()
            if user["role"] == "owner"
            else []
        )
        business = conn.execute("SELECT business FROM settings WHERE id=1").fetchone()[
            "business"
        ]
    return {
        "products": products,
        "sales": [r for r in orders if r["kind"] == "sale"],
        "purchases": [r for r in orders if r["kind"] == "purchase"]
        if user["role"] == "owner"
        else [],
        "suppliers": suppliers,
        "team": team,
        "business": business,
        "user": user,
    }


@app.post("/suppliers", status_code=201)
def create_supplier(data: Supplier, user=Depends(owner)):
    with connect() as conn:
        return conn.execute(
            "INSERT INTO suppliers(name,contact,email,phone,category) VALUES(%s,%s,%s,%s,%s) RETURNING *",
            tuple(data.model_dump().values()),
        ).fetchone()


@app.post("/users", status_code=201)
def create_staff(data: Staff, user=Depends(owner)):
    with connect() as conn:
        return conn.execute(
            "INSERT INTO users(name,email,password_hash,role) VALUES(%s,%s,%s,'staff') RETURNING id,name,email,role",
            (data.name, data.email.lower(), hash_password(data.password)),
        ).fetchone()


@app.post("/products", status_code=201)
def create_product(data: Product, user=Depends(owner)):
    with connect() as conn:
        product = conn.execute(
            "INSERT INTO products(name,sku,category,price,cost,stock,min,supplier,icon,color) VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *",
            tuple(data.model_dump().values()),
        ).fetchone()
        conn.execute(
            "INSERT INTO stock_movements(product_id,delta,balance,reason,user_id) VALUES(%s,%s,%s,%s,%s)",
            (
                product["id"],
                product["stock"],
                product["stock"],
                "Opening stock",
                user["id"],
            ),
        )
        return product


@app.put("/products/{product_id}")
def edit_product(product_id: int, data: Product, user=Depends(owner)):
    # Deliberately never overwrite stock with a stale product edit.
    fields = data.model_dump(exclude={"stock"})
    with connect() as conn:
        row = conn.execute(
            "UPDATE products SET name=%s,sku=%s,category=%s,price=%s,cost=%s,min=%s,supplier=%s,icon=%s,color=%s WHERE id=%s RETURNING *",
            (*fields.values(), product_id),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Product not found.")
        return row


def record_order(
    conn,
    items,
    user,
    kind,
    customer=None,
    payment=None,
    supplier_id=None,
    idempotency_key=None,
):
    """Caller owns transaction. Locks, validation, stock and invoice commit together."""
    quantities = defaultdict(int)
    for item in items:
        quantities[item.product_id] += item.quantity
    request_hash = hashlib.sha256(
        json.dumps(
            {
                "kind": kind,
                "items": sorted(quantities.items()),
                "customer": customer,
                "payment": payment,
                "supplier": supplier_id,
            },
            sort_keys=True,
        ).encode()
    ).hexdigest()
    if idempotency_key:
        lock_key = int.from_bytes(
            hashlib.sha256(f"{user['id']}:{idempotency_key}".encode()).digest()[:8],
            "big",
            signed=True,
        )
        conn.execute("SELECT pg_advisory_xact_lock(%s)", (lock_key,))
        previous = conn.execute(
            "SELECT request_hash,order_id FROM order_requests WHERE user_id=%s AND request_key=%s",
            (user["id"], idempotency_key),
        ).fetchone()
        if previous:
            if previous["request_hash"] != request_hash:
                raise HTTPException(
                    409,
                    "This retry key was already used for a different order. Start a new order.",
                )
            return read_order(conn, previous["order_id"])
    if any(q > 100_000 for q in quantities.values()):
        raise HTTPException(422, "Maximum quantity per product is 100,000.")
    if (
        kind == "purchase"
        and not conn.execute(
            "SELECT id FROM suppliers WHERE id=%s", (supplier_id,)
        ).fetchone()
    ):
        raise HTTPException(422, "Supplier not found.")
    # Stable acquisition order prevents cycles when carts contain multiple products.
    products = conn.execute(
        "SELECT * FROM products WHERE id = ANY(%s) ORDER BY id FOR UPDATE",
        (sorted(quantities),),
    ).fetchall()
    if len(products) != len(quantities):
        raise HTTPException(404, "A product no longer exists.")
    for p in products:
        if kind == "sale" and p["stock"] < quantities[p["id"]]:
            raise HTTPException(
                409, f"Only {p['stock']} units of {p['name']} available."
            )
        if kind == "purchase" and p["supplier"] != supplier_id:
            raise HTTPException(422, f"{p['name']} belongs to a different supplier.")
    total = sum(
        quantities[p["id"]] * p["price" if kind == "sale" else "cost"] for p in products
    )
    order = conn.execute(
        "INSERT INTO orders(kind,customer,supplier,payment,total,staff_id,staff) VALUES(%s,%s,%s,%s,%s,%s,%s) RETURNING id",
        (kind, customer, supplier_id, payment, total, user["id"], user["name"]),
    ).fetchone()
    for p in products:
        qty = quantities[p["id"]]
        conn.execute(
            "UPDATE products SET stock=stock+%s WHERE id=%s",
            ((-1 if kind == "sale" else 1) * qty, p["id"]),
        )
        conn.execute(
            "INSERT INTO order_items(order_id,product_id,name,sku,quantity,price) VALUES(%s,%s,%s,%s,%s,%s)",
            (
                order["id"],
                p["id"],
                p["name"],
                p["sku"],
                qty,
                p["price" if kind == "sale" else "cost"],
            ),
        )
        delta = (-1 if kind == "sale" else 1) * qty
        balance = p["stock"] + delta
        conn.execute(
            "INSERT INTO stock_movements(product_id,delta,balance,reason,order_id,user_id) VALUES(%s,%s,%s,%s,%s,%s)",
            (
                p["id"],
                delta,
                balance,
                "Sale" if kind == "sale" else "Purchase received",
                order["id"],
                user["id"],
            ),
        )
        if kind == "sale" and balance <= p["min"]:
            enqueue(
                conn,
                "stock.low",
                {
                    "product_id": p["id"],
                    "name": p["name"],
                    "sku": p["sku"],
                    "stock": balance,
                    "reorder_level": p["min"],
                    "order_id": order["id"],
                },
            )
    if idempotency_key:
        conn.execute(
            "INSERT INTO order_requests(user_id,request_key,request_hash,order_id) VALUES(%s,%s,%s,%s)",
            (user["id"], idempotency_key, request_hash, order["id"]),
        )
    enqueue(
        conn,
        "sale.completed" if kind == "sale" else "purchase.received",
        {
            "order_id": order["id"],
            "total": total,
            "currency": "PKR",
            "staff": user["name"],
        },
    )
    return read_order(conn, order["id"])


@app.post("/sales", status_code=201)
def create_sale(
    data: Sale,
    user=Depends(current_user),
    idempotency_key: Annotated[str | None, Header(min_length=8, max_length=128)] = None,
):
    with connect() as conn:
        return record_order(
            conn,
            data.items,
            user,
            "sale",
            customer=data.customer,
            payment=data.payment,
            idempotency_key=idempotency_key,
        )


@app.post("/purchases", status_code=201)
def create_purchase(
    data: Purchase,
    user=Depends(owner),
    idempotency_key: Annotated[str | None, Header(min_length=8, max_length=128)] = None,
):
    with connect() as conn:
        return record_order(
            conn,
            data.items,
            user,
            "purchase",
            supplier_id=data.supplier_id,
            idempotency_key=idempotency_key,
        )


@app.put("/settings")
def update_settings(data: Settings, user=Depends(owner)):
    with connect() as conn:
        conn.execute("UPDATE settings SET business=%s WHERE id=1", (data.business,))
    return {"ok": True}


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=10, max_length=256)


class AccountStatus(BaseModel):
    active: bool


@app.put("/me/password")
def change_password(data: PasswordChange, user=Depends(current_user)):
    with connect() as conn:
        account = conn.execute(
            "SELECT password_hash FROM users WHERE id=%s FOR UPDATE", (user["id"],)
        ).fetchone()
        if not verify_password(data.current_password, account["password_hash"]):
            raise HTTPException(401, "Current password is incorrect.")
        conn.execute(
            "UPDATE users SET password_hash=%s WHERE id=%s",
            (hash_password(data.new_password), user["id"]),
        )
        conn.execute("DELETE FROM sessions WHERE user_id=%s", (user["id"],))
    return {"ok": True}


@app.put("/users/{user_id}/status")
def account_status(user_id: int, data: AccountStatus, user=Depends(owner)):
    with connect() as conn:
        target = conn.execute(
            "SELECT role FROM users WHERE id=%s FOR UPDATE", (user_id,)
        ).fetchone()
        if not target:
            raise HTTPException(404, "Account not found.")
        if target["role"] == "owner":
            raise HTTPException(422, "The owner account cannot be disabled.")
        conn.execute("UPDATE users SET active=%s WHERE id=%s", (data.active, user_id))
        if not data.active:
            conn.execute("DELETE FROM sessions WHERE user_id=%s", (user_id,))
    return {"ok": True}


@app.get("/stock-movements")
def stock_movements(user=Depends(owner)):
    with connect() as conn:
        rows = conn.execute(
            "SELECT m.*,p.name,p.sku,u.name AS staff FROM stock_movements m JOIN products p ON p.id=m.product_id JOIN users u ON u.id=m.user_id ORDER BY m.id DESC LIMIT 1000"
        ).fetchall()
    return rows


@app.get("/integrations/status")
def integration_status(user=Depends(owner)):
    with connect() as conn:
        counts = conn.execute(
            "SELECT status,count(*) AS count FROM event_outbox GROUP BY status"
        ).fetchall()
        recent = conn.execute(
            "SELECT id,event_type,status,attempts,last_error,created_at,delivered_at FROM event_outbox ORDER BY created_at DESC LIMIT 20"
        ).fetchall()
    return {
        "configured": bool(os.environ.get("N8N_WEBHOOK_URL")),
        "counts": {r["status"]: r["count"] for r in counts},
        "events": recent,
    }


@app.post("/integrations/retry")
def retry_events(user=Depends(owner)):
    with connect() as conn:
        conn.execute(
            "UPDATE event_outbox SET status='pending',attempts=0,next_attempt_at=now(),last_error=NULL WHERE status='dead'"
        )
    return {"ok": True}
