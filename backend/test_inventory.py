"""Run only against an empty, disposable PostgreSQL database. Truncates tables."""

import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
import pytest
from fastapi.testclient import TestClient
from fastapi import HTTPException
import main


@pytest.fixture(scope="session", autouse=True)
def test_database():
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to a disposable PostgreSQL database.")
    os.environ["DATABASE_URL"] = url
    os.environ["OWNER_PASSWORD"] = "integration-test-password"
    os.environ["OWNER_EMAIL"] = "owner@test.example"


@pytest.fixture
def setup(test_database):
    with TestClient(main.app) as client:
        with main.connect() as conn:
            conn.execute(
                "TRUNCATE order_items,orders,products,suppliers,sessions,login_attempts,users,stock_movements,order_requests,event_outbox RESTART IDENTITY CASCADE"
            )
            conn.execute(
                "INSERT INTO users(name,email,password_hash,role) VALUES('Owner','owner@test.example',%s,'owner')",
                (main.hash_password("integration-test-password"),),
            )
            owner = conn.execute(
                "SELECT id,name,email,role FROM users WHERE role='owner' LIMIT 1"
            ).fetchone()
            supplier = conn.execute(
                "INSERT INTO suppliers(name,contact,email,phone,category) VALUES('Supplier','Contact','a@test.example','123','Electronics') RETURNING id"
            ).fetchone()["id"]
            product = conn.execute(
                "INSERT INTO products(name,sku,category,price,cost,stock,min,supplier) VALUES('Widget','TEST-1','Electronics',1000,600,5,2,%s) RETURNING id",
                (supplier,),
            ).fetchone()["id"]
            other = conn.execute(
                "INSERT INTO products(name,sku,category,price,cost,stock,min,supplier) VALUES('Second widget','TEST-2','Electronics',500,300,1,2,%s) RETURNING id",
                (supplier,),
            ).fetchone()["id"]
        result = client.post(
            "/login",
            json={
                "email": "owner@test.example",
                "password": "integration-test-password",
            },
        )
        assert result.status_code == 200
        headers = {"Authorization": "Bearer " + result.json()["token"]}
        yield client, headers, owner, supplier, product, other


def stock(pid):
    with main.connect() as conn:
        return conn.execute(
            "SELECT stock FROM products WHERE id=%s", (pid,)
        ).fetchone()["stock"]


def test_concurrent_sales_cannot_oversell(setup):
    _, _, user, _, pid, _ = setup
    barrier = Barrier(2)

    def sell():
        barrier.wait()
        try:
            with main.connect() as conn:
                main.record_order(
                    conn,
                    [main.Line(product_id=pid, quantity=4)],
                    user,
                    "sale",
                    customer="Concurrent customer",
                    payment="Cash",
                )
            return 201
        except HTTPException as exc:
            return exc.status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: sell(), range(2)))
    assert sorted(results) == [201, 409]
    assert stock(pid) == 1
    with main.connect() as conn:
        assert conn.execute("SELECT count(*) AS n FROM orders").fetchone()["n"] == 1


def test_multi_product_failure_rolls_back(setup):
    client, h, _, _, pid, other = setup
    r = client.post(
        "/sales",
        headers=h,
        json={
            "items": [
                {"product_id": pid, "quantity": 2},
                {"product_id": other, "quantity": 2},
            ]
        },
    )
    assert r.status_code == 409
    assert stock(pid) == 5 and stock(other) == 1
    with main.connect() as conn:
        assert conn.execute("SELECT count(*) AS n FROM orders").fetchone()["n"] == 0


def test_duplicate_lines_are_aggregated(setup):
    client, h, _, _, pid, _ = setup
    r = client.post(
        "/sales",
        headers=h,
        json={
            "items": [
                {"product_id": pid, "quantity": 3},
                {"product_id": pid, "quantity": 3},
            ]
        },
    )
    assert r.status_code == 409 and stock(pid) == 5


def test_server_prices_cannot_be_tampered(setup):
    client, h, _, _, pid, _ = setup
    r = client.post(
        "/sales",
        headers=h,
        json={"items": [{"product_id": pid, "quantity": 2, "price": 1}], "total": 2},
    )
    assert r.status_code == 201
    assert r.json()["total"] == 2000 and r.json()["items"][0]["price"] == 1000
    assert stock(pid) == 3


def test_receiving_purchase_increases_stock(setup):
    client, h, _, sid, pid, _ = setup
    r = client.post(
        "/purchases",
        headers=h,
        json={"supplier_id": sid, "items": [{"product_id": pid, "quantity": 8}]},
    )
    assert r.status_code == 201 and stock(pid) == 13
    assert r.json()["total"] == 4800


def test_stale_product_edit_does_not_overwrite_stock(setup):
    client, h, _, _, pid, _ = setup
    p = next(
        p for p in client.get("/state", headers=h).json()["products"] if p["id"] == pid
    )
    client.post(
        "/sales", headers=h, json={"items": [{"product_id": pid, "quantity": 2}]}
    )
    p["name"] = "Updated widget"
    r = client.put(f"/products/{pid}", headers=h, json=p)
    assert r.status_code == 200 and stock(pid) == 3


def test_staff_cannot_manage_products_or_team(setup):
    client, h, _, _, pid, _ = setup
    r = client.post(
        "/users",
        headers=h,
        json={
            "name": "Staff",
            "email": "staff@test.example",
            "password": "staff-password-123",
        },
    )
    assert r.status_code in (201, 409)
    login = client.post(
        "/login", json={"email": "staff@test.example", "password": "staff-password-123"}
    )
    staff = {"Authorization": "Bearer " + login.json()["token"]}
    assert (
        client.post(
            "/users",
            headers=staff,
            json={
                "name": "Other",
                "email": "other@test.example",
                "password": "other-password-123",
            },
        ).status_code
        == 403
    )
    p = client.get("/state", headers=staff).json()["products"][0]
    assert client.put(f"/products/{pid}", headers=staff, json=p).status_code == 403
    assert (
        client.post(
            "/sales",
            headers=staff,
            json={"items": [{"product_id": pid, "quantity": 1}]},
        ).status_code
        == 201
    )
    assert len(client.get("/state", headers=staff).json()["team"]) == 1


@pytest.mark.parametrize("quantity", [0, -1, 1.5])
def test_invalid_quantities_rejected(setup, quantity):
    client, h, _, _, pid, _ = setup
    assert (
        client.post(
            "/sales",
            headers=h,
            json={"items": [{"product_id": pid, "quantity": quantity}]},
        ).status_code
        == 422
    )
    assert stock(pid) == 5


def test_logout_revokes_session(setup):
    client, h, *_ = setup
    assert client.post("/logout", headers=h).status_code == 200
    assert client.get("/state", headers=h).status_code == 401


def test_anonymous_cannot_read_or_write(setup):
    client, _, _, _, pid, _ = setup
    assert client.get("/state").status_code == 401
    assert (
        client.post(
            "/sales", json={"items": [{"product_id": pid, "quantity": 1}]}
        ).status_code
        == 401
    )


def test_retry_key_returns_original_invoice(setup):
    client, h, _, _, pid, _ = setup
    h = {**h, "Idempotency-Key": "retry-order-123"}
    body = {"items": [{"product_id": pid, "quantity": 2}]}
    first = client.post("/sales", headers=h, json=body)
    second = client.post("/sales", headers=h, json=body)
    assert first.status_code == second.status_code == 201
    assert first.json()["id"] == second.json()["id"]
    assert stock(pid) == 3
    with main.connect() as conn:
        assert conn.execute("SELECT count(*) AS n FROM orders").fetchone()["n"] == 1
        assert (
            conn.execute("SELECT count(*) AS n FROM stock_movements").fetchone()["n"]
            == 1
        )
        assert (
            conn.execute("SELECT count(*) AS n FROM event_outbox").fetchone()["n"] == 1
        )


def test_retry_key_cannot_be_reused_for_different_order(setup):
    client, h, _, _, pid, _ = setup
    h = {**h, "Idempotency-Key": "retry-order-123"}
    assert (
        client.post(
            "/sales", headers=h, json={"items": [{"product_id": pid, "quantity": 1}]}
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/sales", headers=h, json={"items": [{"product_id": pid, "quantity": 2}]}
        ).status_code
        == 409
    )
    assert stock(pid) == 4


def test_concurrent_identical_retries_create_one_order(setup):
    _, _, user, _, pid, _ = setup
    barrier = Barrier(2)

    def sell():
        barrier.wait()
        with main.connect() as conn:
            return main.record_order(
                conn,
                [main.Line(product_id=pid, quantity=4)],
                user,
                "sale",
                customer="Test",
                payment="Cash",
                idempotency_key="same-concurrent-key",
            )["id"]

    with ThreadPoolExecutor(max_workers=2) as pool:
        ids = list(pool.map(lambda _: sell(), range(2)))
    assert ids[0] == ids[1] and stock(pid) == 1


def test_stock_audit_and_low_stock_event_are_atomic(setup):
    client, h, _, _, pid, _ = setup
    result = client.post(
        "/sales", headers=h, json={"items": [{"product_id": pid, "quantity": 4}]}
    )
    assert result.status_code == 201
    rows = client.get("/stock-movements", headers=h).json()
    assert len(rows) == 1 and rows[0]["delta"] == -4 and rows[0]["balance"] == 1
    with main.connect() as conn:
        types = [
            r["event_type"]
            for r in conn.execute("SELECT event_type FROM event_outbox").fetchall()
        ]
        assert sorted(types) == ["sale.completed", "stock.low"]


def test_purchase_retry_is_safe(setup):
    client, h, _, sid, pid, _ = setup
    h = {**h, "Idempotency-Key": "purchase-retry-123"}
    body = {"supplier_id": sid, "items": [{"product_id": pid, "quantity": 10}]}
    a = client.post("/purchases", headers=h, json=body)
    b = client.post("/purchases", headers=h, json=body)
    assert (
        a.status_code == 201 and a.json()["id"] == b.json()["id"] and stock(pid) == 15
    )


def test_disabled_staff_sessions_are_revoked(setup):
    client, h, *_ = setup
    staff = client.post(
        "/users",
        headers=h,
        json={
            "name": "Staff",
            "email": "staff@test.example",
            "password": "staff-password-123",
        },
    ).json()
    login = client.post(
        "/login", json={"email": "staff@test.example", "password": "staff-password-123"}
    ).json()
    sh = {"Authorization": "Bearer " + login["token"]}
    assert (
        client.put(
            f"/users/{staff['id']}/status", headers=h, json={"active": False}
        ).status_code
        == 200
    )
    assert client.get("/state", headers=sh).status_code == 401
    assert (
        client.post(
            "/login",
            json={"email": "staff@test.example", "password": "staff-password-123"},
        ).status_code
        == 401
    )
    assert (
        client.put(
            f"/users/{staff['id']}/status", headers=h, json={"active": True}
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/login",
            json={"email": "staff@test.example", "password": "staff-password-123"},
        ).status_code
        == 200
    )


def test_password_change_preserves_spaces_and_revokes_sessions(setup):
    client, h, *_ = setup
    new_password = "  a new password with spaces  "
    assert (
        client.put(
            "/me/password",
            headers=h,
            json={"current_password": "wrong", "new_password": new_password},
        ).status_code
        == 401
    )
    assert (
        client.put(
            "/me/password",
            headers=h,
            json={
                "current_password": "integration-test-password",
                "new_password": new_password,
            },
        ).status_code
        == 200
    )
    assert client.get("/state", headers=h).status_code == 401
    assert (
        client.post(
            "/login", json={"email": "owner@test.example", "password": new_password}
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/login",
            json={"email": "owner@test.example", "password": new_password.strip()},
        ).status_code
        == 401
    )


def test_owner_cannot_be_disabled(setup):
    client, h, user, *_ = setup
    assert (
        client.put(
            f"/users/{user['id']}/status", headers=h, json={"active": False}
        ).status_code
        == 422
    )


def test_outbox_retries_and_delivers_stable_event_id(setup, monkeypatch):
    import httpx
    from worker import deliver_once

    client, h, _, _, pid, _ = setup
    client.post(
        "/sales", headers=h, json={"items": [{"product_id": pid, "quantity": 1}]}
    )
    monkeypatch.setenv("N8N_WEBHOOK_URL", "https://example.test/webhook")
    monkeypatch.setenv("N8N_WEBHOOK_SECRET", "integration-webhook-secret")
    received = []

    def handler(request):
        received.append(dict(request.headers))
        return httpx.Response(500 if len(received) == 1 else 200)

    with httpx.Client(transport=httpx.MockTransport(handler)) as delivery:
        assert deliver_once(delivery)
        with main.connect() as conn:
            event = conn.execute("SELECT * FROM event_outbox").fetchone()
            assert event["status"] == "pending" and event["attempts"] == 1
            conn.execute("UPDATE event_outbox SET next_attempt_at=now()")
        assert deliver_once(delivery)
    assert received[0]["x-stockroom-event-id"] == received[1]["x-stockroom-event-id"]
    assert received[0]["x-stockroom-secret"] == "integration-webhook-secret"
    with main.connect() as conn:
        event = conn.execute("SELECT * FROM event_outbox").fetchone()
        assert event["status"] == "delivered" and event["attempts"] == 2


def test_failed_sale_does_not_emit_events_or_audit(setup):
    client, h, _, _, pid, _ = setup
    assert (
        client.post(
            "/sales", headers=h, json={"items": [{"product_id": pid, "quantity": 6}]}
        ).status_code
        == 409
    )
    with main.connect() as conn:
        assert (
            conn.execute("SELECT count(*) AS n FROM event_outbox").fetchone()["n"] == 0
        )
        assert (
            conn.execute("SELECT count(*) AS n FROM stock_movements").fetchone()["n"]
            == 0
        )


def test_migrations_can_be_reapplied_without_data_loss(setup):
    from migrate import migrate

    _, _, _, _, pid, _ = setup
    with main.connect() as conn:
        migrate(conn)
        assert (
            conn.execute("SELECT count(*) AS n FROM schema_migrations").fetchone()["n"]
            == 2
        )
    assert stock(pid) == 5
