import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Package,
  ShoppingBag,
  ShoppingCart,
  Truck,
  Users,
  Settings,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowRight,
  Plus,
  Search,
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  X,
  Check,
  Download,
  CalendarDays,
  LogOut,
  Headphones,
  Backpack,
  Coffee,
  Keyboard,
  Shirt,
  Lamp,
  Milk,
  Speaker,
  BookOpen,
  Mouse,
  Clock,
  Box,
  SlidersHorizontal,
  Printer,
  Trash2,
  Pencil,
  Menu,
  ShieldCheck,
  AlertTriangle,
  Wallet,
  Receipt,
  Layers,
  Command,
  ExternalLink,
} from "lucide-react";
import { initial, money } from "./data";
import "./style.css";
import { StockLedger, PasswordPanel, IntegrationPanel } from "./Operations";
const API = import.meta.env.VITE_API_URL;
const icons = {
  headphones: Headphones,
  backpack: Backpack,
  coffee: Coffee,
  keyboard: Keyboard,
  shirt: Shirt,
  lamp: Lamp,
  bottle: Milk,
  speaker: Speaker,
  book: BookOpen,
  bag: ShoppingBag,
  mouse: Mouse,
  clock: Clock,
};
const nav = [
  ["Overview", LayoutDashboard],
  ["Inventory", Package],
  ["Sales", ShoppingBag],
  ["Purchases", ShoppingCart],
  ["Suppliers", Truck],
  ["Team", Users],
  ["Stock history", Layers],
];
const fmtDate = (d) =>
  new Date(d).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
const rs = (n) => (
  <>
    <span className="currency">Rs.</span> {money(n)}
  </>
);
function Thumb({ product, small = false }) {
  const I = icons[product?.icon] || Box;
  return (
    <div
      className={"thumb " + (small ? "small" : "")}
      style={{ background: product?.color || "#e7eae5" }}
    >
      <I size={small ? 20 : 28} strokeWidth={1.5} />
    </div>
  );
}
function App() {
  const [db, setDb] = useState(() => {
    if (API)
      return {
        products: [],
        sales: [],
        purchases: [],
        suppliers: [],
        team: [],
        business: "Stockroom Store",
      };
    try {
      return JSON.parse(localStorage.getItem("stockroom-v1")) || initial();
    } catch {
      return initial();
    }
  });
  const [page, setPage] = useState("Overview"),
    [search, setSearch] = useState(""),
    [category, setCategory] = useState("All categories"),
    [stockFilter, setStockFilter] = useState("all"),
    [range, setRange] = useState("7"),
    [modal, setModal] = useState(null),
    [toast, setToast] = useState(""),
    [alerts, setAlerts] = useState(false),
    [mobile, setMobile] = useState(false),
    [role, setRole] = useState("owner"),
    [profile, setProfile] = useState(false),
    [cart, setCart] = useState([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [token, setToken] = useState(
      () => sessionStorage.getItem("stockroom-token") || "",
    ),
    [user, setUser] = useState(null),
    [connectionError, setConnectionError] = useState(""),
    [loaded, setLoaded] = useState(!API);
  const owner = role === "owner";
  const low = db.products.filter((p) => p.stock <= p.min);
  const totalStock = db.products.reduce((s, p) => s + p.stock, 0);
  useEffect(() => {
    if (!API) localStorage.setItem("stockroom-v1", JSON.stringify(db));
  }, [db]);
  useEffect(() => {
    const h = (e) => {
      if (e.key === "Escape") {
        setModal(null);
        setAlerts(false);
        setProfile(false);
        setMobile(false);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  useEffect(() => {
    if (toast) {
      let t = setTimeout(() => setToast(""), 4000);
      return () => clearTimeout(t);
    }
  }, [toast]);
  async function request(path, method = "GET", body, extraHeaders = {}) {
    let r;
    try {
      r = await fetch(API + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...extraHeaders,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw Error(
        method === "POST" && ["/sales", "/purchases"].includes(path)
          ? "Cannot reach the server. Your order may have completed; retry this same order safely when the connection returns."
          : "Cannot reach the server. Check your connection and try again.",
      );
    }
    let d;
    try {
      d = await r.json();
    } catch {
      throw Error(
        "The server returned an unexpected response. Please try again.",
      );
    }
    if (!r.ok) {
      let message =
        typeof d.detail === "string"
          ? d.detail
          : "Please check the entered values.";
      let error = Error(message);
      error.status = r.status;
      throw error;
    }
    return d;
  }
  async function refresh() {
    let d = await request("/state");
    setDb(d);
    setUser(d.user);
    setRole(d.user.role);
    setLoaded(true);
    setConnectionError("");
  }
  useEffect(() => {
    if (!API || !token) return;
    const sync = () =>
      refresh().catch((e) => {
        if (e.status === 401) {
          sessionStorage.removeItem("stockroom-token");
          setToken("");
          setUser(null);
          setLoaded(false);
        } else setConnectionError(e.message);
      });
    sync();
    const id = setInterval(sync, 15000);
    window.addEventListener("focus", sync);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", sync);
    };
  }, [token]);
  function go(p) {
    setPage(p);
    setSearch("");
    setMobile(false);
  }
  function open(type, data = {}) {
    setError("");
    if (["product", "purchase"].includes(type) && !db.suppliers.length) {
      go("Suppliers");
      setToast("Add a supplier before adding products or receiving stock.");
      return;
    }
    setModal({ type, requestKey: crypto.randomUUID(), ...data });
    setCart([]);
  }
  function update(fn) {
    setDb((d) => fn(structuredClone(d)));
  }
  async function save(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    let f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      if (modal.type === "product") {
        let product = {
          ...modal.product,
          ...f,
          id: modal.product?.id || Date.now(),
          price: +f.price,
          cost: +f.cost,
          stock: +f.stock,
          min: +f.min,
          supplier: +f.supplier,
          icon: modal.product?.icon || "bag",
          color: modal.product?.color || "#e5e9e2",
        };
        if (
          db.products.some(
            (p) =>
              p.sku.toLowerCase() === f.sku.trim().toLowerCase() &&
              p.id !== product.id,
          )
        )
          throw Error("This SKU already exists. Use a unique SKU.");
        if (API)
          await request(
            "/products" + (modal.product ? "/" + product.id : ""),
            modal.product ? "PUT" : "POST",
            product,
          );
        else
          update((d) => {
            if (!modal.product) {
              d.movements = d.movements || [];
              d.movements.push({
                id: crypto.randomUUID(),
                created_at: new Date().toISOString(),
                product_id: product.id,
                name: product.name,
                sku: product.sku,
                delta: product.stock,
                balance: product.stock,
                reason: "Opening stock",
                staff: owner ? "Fahad Ali" : "Ayesha Khan",
              });
            }
            d.products = modal.product
              ? d.products.map((p) =>
                  p.id === product.id ? { ...product, stock: p.stock } : p,
                )
              : [...d.products, product];
            return d;
          });
        setToast(
          modal.product ? "Product updated" : "Product added to inventory",
        );
      }
      if (modal.type === "supplier") {
        let supplier = { ...f, id: Date.now() };
        if (API) await request("/suppliers", "POST", supplier);
        else
          update((d) => {
            d.suppliers.push(supplier);
            return d;
          });
        setToast("Supplier added");
      }
      if (modal.type === "team") {
        if (
          db.team.some((t) => t.email.toLowerCase() === f.email.toLowerCase())
        )
          throw Error("An account with this email already exists.");
        if (API) await request("/users", "POST", f);
        else
          update((d) => {
            d.team.push({ ...f, id: Date.now(), role: "staff" });
            return d;
          });
        setToast("Staff account created");
      }
      if (modal.type === "sale" || modal.type === "purchase") {
        if (!cart.length) throw Error("Add at least one product.");
        let sale = modal.type === "sale";
        let items = cart.map((c) => {
          let p = db.products.find((p) => p.id === c.id);
          if (sale && c.quantity > p.stock)
            throw Error(`Only ${p.stock} units of ${p.name} available.`);
          return {
            product_id: p.id,
            name: p.name,
            sku: p.sku,
            quantity: c.quantity,
            price: sale ? p.price : p.cost,
          };
        });
        let record = {
          id: Date.now(),
          date: new Date().toISOString(),
          ...f,
          supplier: +f.supplier,
          items,
          total: items.reduce((s, i) => s + i.price * i.quantity, 0),
          staff: user?.name || (owner ? "Fahad Ali" : "Ayesha Khan"),
        };
        if (API) {
          record = await request(
            sale ? "/sales" : "/purchases",
            "POST",
            {
              ...f,
              supplier_id: +f.supplier,
              items: items.map((i) => ({
                product_id: i.product_id,
                quantity: i.quantity,
              })),
            },
            { "Idempotency-Key": modal.requestKey },
          );
          await refresh();
        } else {
          if (!navigator.locks)
            throw Error(
              "Use a browser with Web Locks support to record demo transactions safely.",
            );
          await navigator.locks.request("stockroom-ledger", () => {
            const latest =
              JSON.parse(localStorage.getItem("stockroom-v1")) || db;
            for (const i of items) {
              const p = latest.products.find((p) => p.id === i.product_id);
              if (!p) throw Error("A product was removed. Refresh and retry.");
              if (sale && p.stock < i.quantity)
                throw Error(
                  `Stock changed: only ${p.stock} ${p.name} available.`,
                );
            }
            latest.movements = latest.movements || [];
            for (const i of items) {
              const p = latest.products.find((p) => p.id === i.product_id);
              latest.movements.push({
                id: crypto.randomUUID(),
                created_at: record.date,
                product_id: p.id,
                name: p.name,
                sku: p.sku,
                delta: (sale ? -1 : 1) * i.quantity,
                balance: p.stock + (sale ? -1 : 1) * i.quantity,
                reason: sale ? "Sale" : "Purchase received",
                order_id: record.id,
                staff: record.staff,
              });
            }
            items.forEach(
              (i) =>
                (latest.products.find((p) => p.id === i.product_id).stock +=
                  (sale ? -1 : 1) * i.quantity),
            );
            latest[sale ? "sales" : "purchases"].push(record);
            localStorage.setItem("stockroom-v1", JSON.stringify(latest));
            setDb(latest);
          });
        }
        setToast(
          sale
            ? "Sale completed. Stock updated."
            : "Purchase received. Stock updated.",
        );
        setModal(sale ? { type: "invoice", record } : null);
        setBusy(false);
        return;
      }
      if (API) await refresh();
      setModal(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let h = (e) => {
      if (e.key === "stockroom-v1" && e.newValue) setDb(JSON.parse(e.newValue));
    };
    window.addEventListener("storage", h);
    return () => window.removeEventListener("storage", h);
  }, []);
  const filtered = db.products.filter(
    (p) =>
      (p.name + " " + p.sku).toLowerCase().includes(search.toLowerCase()) &&
      (category === "All categories" || p.category === category) &&
      (stockFilter === "all" ||
        (stockFilter === "low" ? p.stock <= p.min : p.stock === 0)),
  );
  const days = +range;
  const start = new Date();
  start.setDate(start.getDate() - days + 1);
  start.setHours(0, 0, 0, 0);
  const periodSales = db.sales.filter((s) => new Date(s.date) >= start);
  const revenue = periodSales.reduce((s, r) => s + r.total, 0);
  const chart = Array.from({ length: days }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    return {
      label: d.toLocaleDateString("en-US", {
        weekday: "short",
        day: days > 7 ? "numeric" : undefined,
      }),
      value: periodSales
        .filter((s) => new Date(s.date).toDateString() === d.toDateString())
        .reduce((s, r) => s + r.total, 0),
    };
  });
  const best = db.products
    .map((p) => ({
      ...p,
      sold: periodSales.reduce(
        (s, r) =>
          s +
          r.items
            .filter((i) => i.product_id === p.id)
            .reduce((a, i) => a + i.quantity, 0),
        0,
      ),
    }))
    .sort((a, b) => b.sold - a.sold)
    .slice(0, 4);
  const categories = [...new Set(db.products.map((p) => p.category))];
  const value = db.products.reduce((s, p) => s + p.stock * p.cost, 0);
  function exportCSV() {
    let rows =
      page === "Sales" || page === "Overview"
        ? (page === "Overview" ? periodSales : db.sales).map((s) => ({
            invoice: "INV-" + s.id,
            date: s.date,
            customer: s.customer,
            total: s.total,
            payment: s.payment,
          }))
        : page === "Purchases"
          ? db.purchases.map((p) => ({
              purchase: p.id,
              date: p.date,
              total: p.total,
            }))
          : filtered.map(({ name, sku, category, stock, price, cost }) => ({
              name,
              sku,
              category,
              stock,
              price,
              cost,
            }));
    if (!rows.length) {
      setToast("No records to export");
      return;
    }
    let keys = Object.keys(rows[0]);
    let csv = [
      keys.join(","),
      ...rows.map((r) =>
        keys
          .map(
            (k) =>
              '"' +
              String(
                typeof r[k] === "string" && /^[=+@\-]/.test(r[k])
                  ? "'" + r[k]
                  : (r[k] ?? ""),
              ).replaceAll('"', '""') +
              '"',
          )
          .join(","),
      ),
    ].join("\n");
    let url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    let a = document.createElement("a");
    a.href = url;
    a.download = `stockroom-${page.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setToast("CSV exported");
  }
  function addCart(id) {
    let p = db.products.find((p) => p.id === +id);
    if (!p || cart.some((c) => c.id === p.id)) return;
    setCart([...cart, { id: p.id, quantity: 1 }]);
  }
  if (API && !token)
    return (
      <div className="login">
        <div className="login-card">
          <Logo />
          <h1>Welcome to Stockroom.</h1>
          <p>Sign in to your inventory workspace.</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError("");
              let f = Object.fromEntries(new FormData(e.currentTarget));
              try {
                let r = await request("/login", "POST", f);
                sessionStorage.setItem("stockroom-token", r.token);
                setUser(r.user);
                setRole(r.user.role);
                setToken(r.token);
              } catch (e) {
                setError(e.message);
              }
            }}
          >
            <label>
              Email
              <input name="email" type="email" required />
            </label>
            <label>
              Password
              <input name="password" type="password" required />
            </label>
            {error && <p className="error">{error}</p>}
            <button className="button primary">Sign in</button>
          </form>
        </div>
      </div>
    );
  if (API && token && !loaded)
    return (
      <div className="login">
        <div className="login-card">
          <Logo />
          <h1>Opening your workspace…</h1>
          <p>
            {connectionError || "Loading inventory and sales from your server."}
          </p>
          <button
            className="button"
            onClick={() =>
              refresh().catch((e) => setConnectionError(e.message))
            }
          >
            Try again
          </button>
        </div>
      </div>
    );
  return (
    <div className="app">
      <aside className={"sidebar " + (mobile ? "show" : "")}>
        <Logo />
        <div className="workspace">
          <div className="workspace-icon">S</div>
          <div>
            <strong>{db.business}</strong>
            <span>Business workspace</span>
          </div>
          <ChevronDown size={15} />
        </div>
        <div className="nav-caption">WORKSPACE</div>
        <nav>
          {nav
            .filter(
              ([n]) =>
                owner ||
                !["Team", "Suppliers", "Purchases", "Stock history"].includes(
                  n,
                ),
            )
            .map(([n, I]) => (
              <button
                key={n}
                className={page === n ? "active" : ""}
                onClick={() => go(n)}
              >
                <I size={19} />
                <span>{n}</span>
                {n === "Inventory" && <em>{db.products.length}</em>}
              </button>
            ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="tip">
            <div className="tip-mark">
              <Layers size={20} />
            </div>
            <strong>A little order. A lot of growth.</strong>
            <p>Everything you need to keep your business moving.</p>
            <button onClick={() => open("guide")}>
              Explore your workspace
            </button>
          </div>
          <button
            className={"settings " + (page === "Settings" ? "selected" : "")}
            onClick={() => go("Settings")}
          >
            <Settings size={18} /> Settings
          </button>
          <div
            className="account"
            onClick={() => setProfile(!profile)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === "Enter" && setProfile(!profile)}
          >
            <div className="avatar">{owner ? "FA" : "AK"}</div>
            <div>
              <strong>
                {user?.name || (owner ? "Fahad Ali" : "Ayesha Khan")}
              </strong>
              <span>{owner ? "Store owner" : "Staff member"}</span>
            </div>
            <ChevronDown size={15} />
          </div>
          {profile && (
            <div className="profile-menu">
              {!API ? (
                <>
                  <b>Preview workspace as</b>
                  <button
                    onClick={() => {
                      setRole(owner ? "staff" : "owner");
                      setProfile(false);
                      go("Overview");
                      setToast("Demo role changed");
                    }}
                  >
                    Switch to {owner ? "staff" : "owner"} view
                  </button>
                </>
              ) : (
                <button
                  onClick={() => {
                    request("/logout", "POST")
                      .catch((e) => setToast(e.message))
                      .finally(() => {
                        sessionStorage.removeItem("stockroom-token");
                        setToken("");
                        setUser(null);
                        setRole("owner");
                        setLoaded(false);
                        setProfile(false);
                        setMobile(false);
                      });
                  }}
                >
                  <LogOut size={16} /> Sign out
                </button>
              )}
            </div>
          )}
        </div>
      </aside>
      <main>
        <header>
          <div className="breadcrumb">
            <button
              className="mobile-menu"
              onClick={() => setMobile(!mobile)}
              aria-label="Toggle navigation"
            >
              <Menu size={20} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={13} />
            <strong>{page}</strong>
          </div>
          <div className="header-right">
            <span className="demo-tag">
              <i />
              {API ? "Connected workspace" : "Interactive demo"}
            </span>
            <div className="notification-wrap">
              <button
                className="notification"
                aria-label="Stock notifications"
                onClick={() => setAlerts(!alerts)}
              >
                <Bell size={19} />
                {low.length > 0 && <i />}
              </button>
              {alerts && (
                <div className="alerts">
                  <div>
                    <strong>Stock alerts</strong>
                    <span>{low.length} products need attention</span>
                  </div>
                  {low.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => {
                        go("Inventory");
                        setStockFilter("low");
                        setAlerts(false);
                      }}
                    >
                      <Thumb product={p} small />
                      <span>
                        <b>{p.name}</b>
                        <small>
                          {p.stock === 0
                            ? "Out of stock"
                            : `${p.stock} left · reorder at ${p.min}`}
                        </small>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="header-avatar">{owner ? "FA" : "AK"}</div>
          </div>
        </header>
        <div className="content">
          {connectionError && (
            <div className="error" role="alert">
              {connectionError}
            </div>
          )}
          <div className="page-top">
            <div>
              <div className="eyebrow">YOUR BUSINESS, AT A GLANCE</div>
              <h1>{page === "Overview" ? "Overview" : page}</h1>
              <p>
                {
                  {
                    Overview:
                      "A clear view of what’s selling and what’s in stock.",
                    Inventory:
                      "Keep your shelves stocked and your business moving.",
                    Sales: "Every sale, every detail. All in one place.",
                    Purchases:
                      "Bring new stock in. Keep your inventory in balance.",
                    Suppliers: "Good business starts with good partnerships.",
                    Team: "The people who keep your store moving.",
                    Settings: "Make this workspace your own.",
                    "Stock history":
                      "Follow every unit from the shelf to the sale.",
                  }[page]
                }
              </p>
            </div>
            <div className="page-actions">
              {["Overview", "Sales", "Purchases"].includes(page) && (
                <button className="button" onClick={exportCSV}>
                  <Download size={16} /> Export
                </button>
              )}
              {[
                "Overview",
                "Inventory",
                "Sales",
                "Purchases",
                "Suppliers",
                "Team",
              ].includes(page) && (
                <button
                  className="button primary"
                  onClick={() =>
                    open(
                      {
                        Overview: "sale",
                        Inventory: owner ? "product" : "sale",
                        Sales: "sale",
                        Purchases: "purchase",
                        Suppliers: "supplier",
                        Team: "team",
                      }[page],
                    )
                  }
                >
                  <Plus size={17} />
                  {
                    {
                      Overview: "New sale",
                      Inventory: owner ? "Add product" : "New sale",
                      Sales: "New sale",
                      Purchases: "New purchase",
                      Suppliers: "Add supplier",
                      Team: "Add staff",
                    }[page]
                  }
                </button>
              )}
            </div>
          </div>
          {page === "Overview" && (
            <>
              <div className="overview-tools">
                <div className="section-label">
                  <span className="live-dot" /> Business performance
                </div>
                <label className="range-select">
                  <CalendarDays size={15} />
                  <select
                    aria-label="Reporting period"
                    value={range}
                    onChange={(e) => setRange(e.target.value)}
                  >
                    <option value="7">Last 7 days</option>
                    <option value="30">Last 30 days</option>
                    <option value="1">Today</option>
                  </select>
                </label>
              </div>
              <div className="stats">
                <Stat
                  title="Total revenue"
                  icon={Wallet}
                  value={rs(revenue)}
                  detail={`${periodSales.length} completed sales`}
                  accent
                />
                <Stat
                  title="Sales orders"
                  icon={Receipt}
                  value={periodSales.length}
                  detail={`${days === 1 ? "Today" : "Over the last " + days + " days"}`}
                />
                <Stat
                  title="Products in stock"
                  icon={Package}
                  value={money(totalStock)}
                  detail={`Across ${db.products.length} unique products`}
                />
                <Stat
                  title="Low stock items"
                  icon={AlertTriangle}
                  value={String(low.length).padStart(2, "0")}
                  detail="Products below reorder level"
                  warning
                  onClick={() => {
                    go("Inventory");
                    setStockFilter("low");
                  }}
                />
              </div>
              <div className="analytics-grid">
                <section className="panel revenue-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Sales overview</h2>
                      <p>Your revenue over time</p>
                    </div>
                    <div className="legend">
                      <i /> Revenue <span>PKR</span>
                    </div>
                  </div>
                  <RevenueChart data={chart} />
                  <div className="chart-footer">
                    <span>
                      <i /> Total revenue
                    </span>
                    <strong>{rs(revenue)}</strong>
                    <span className="chart-note">
                      {periodSales.length} sales in this period
                    </span>
                  </div>
                </section>
                <section className="panel stock-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Inventory health</h2>
                      <p>A snapshot of your stock</p>
                    </div>
                    <Layers size={18} />
                  </div>
                  <Donut products={db.products} />
                  <div className="stock-key">
                    {[
                      [
                        "Healthy stock",
                        db.products.filter((p) => p.stock > p.min).length,
                        "#1c5b4c",
                      ],
                      [
                        "Low stock",
                        low.filter((p) => p.stock > 0).length,
                        "#d8a866",
                      ],
                      [
                        "Out of stock",
                        low.filter((p) => p.stock === 0).length,
                        "#dce3de",
                      ],
                    ].map(([label, n, c]) => (
                      <div key={label}>
                        <span>
                          <i style={{ background: c }} />
                          {label}
                        </span>
                        <b>
                          {n} <small>products</small>
                        </b>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
              <div className="bottom-grid">
                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>
                        Recent sales{" "}
                        <span className="count">{db.sales.length}</span>
                      </h2>
                      <p>The latest activity in your store</p>
                    </div>
                    <button className="text-button" onClick={() => go("Sales")}>
                      View all sales
                    </button>
                  </div>
                  <SalesTable
                    sales={[...db.sales].reverse().slice(0, 5)}
                    onInvoice={(r) => open("invoice", { record: r })}
                    compact
                  />
                </section>
                <section className="panel best">
                  <div className="panel-heading">
                    <div>
                      <h2>Top selling products</h2>
                      <p>Your customers’ favorites</p>
                    </div>
                    <span className="subtle">
                      {days === 1 ? "Today" : days + " days"}
                    </span>
                  </div>
                  {best.map((p, i) => (
                    <button
                      className="best-row"
                      key={p.id}
                      onClick={() => {
                        go("Inventory");
                        setSearch(p.name);
                      }}
                    >
                      <span className="rank">{i + 1}</span>
                      <Thumb product={p} small />
                      <div>
                        <strong>{p.name}</strong>
                        <small>{p.sold} units sold</small>
                      </div>
                      <b>{rs(p.sold * p.price)}</b>
                    </button>
                  ))}
                  <button
                    className="best-footer"
                    onClick={() => go("Inventory")}
                  >
                    Explore your inventory
                  </button>
                </section>
              </div>
              <div className="footer">
                <span>
                  <ShieldCheck size={14} /> A little more clarity for your
                  business.
                </span>
                <span>
                  {API
                    ? "Live business data"
                    : "Sample data · Changes saved in this browser"}
                  <span className="footer-dot">·</span> PKR
                </span>
              </div>
            </>
          )}
          {page === "Inventory" && (
            <>
              <div className="mini-stats">
                <span>
                  <b>{db.products.length}</b> Total products
                </span>
                <span>
                  <b>{totalStock}</b> Units in stock
                </span>
                <span>
                  <b>{rs(value)}</b> Inventory value
                </span>
                <span className="warn">
                  <b>{low.length}</b> Need restocking
                </span>
              </div>
              <section className="panel">
                <div className="table-toolbar">
                  <SearchBox
                    value={search}
                    onChange={setSearch}
                    placeholder="Search products or SKU…"
                  />
                  <div className="filters">
                    <select
                      aria-label="Category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                    >
                      <option>All categories</option>
                      {categories.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                    <select
                      aria-label="Stock status"
                      value={stockFilter}
                      onChange={(e) => setStockFilter(e.target.value)}
                    >
                      <option value="all">All stock statuses</option>
                      <option value="low">Low stock</option>
                      <option value="out">Out of stock</option>
                    </select>
                    <button
                      className="icon-button"
                      onClick={exportCSV}
                      title="Export inventory"
                    >
                      <Download size={17} />
                    </button>
                  </div>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>SKU</th>
                        <th>Category</th>
                        <th>Stock level</th>
                        <th>Unit price</th>
                        <th>Status</th>
                        {owner && <th />}
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((p) => (
                        <tr key={p.id}>
                          <td>
                            <div className="product-cell">
                              <Thumb product={p} small />
                              <strong>{p.name}</strong>
                            </div>
                          </td>
                          <td className="sku">{p.sku}</td>
                          <td>{p.category}</td>
                          <td>
                            <strong>{p.stock}</strong>{" "}
                            <span className="subtle">units</span>
                          </td>
                          <td className="price">{rs(p.price)}</td>
                          <td>
                            <StockBadge p={p} />
                          </td>
                          {owner && (
                            <td>
                              <button
                                className="icon-button"
                                title={"Edit " + p.name}
                                onClick={() => open("product", { product: p })}
                              >
                                <Pencil size={15} />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!filtered.length && (
                    <Empty
                      title="No products found"
                      text="Try another search or change your filters."
                    />
                  )}
                </div>
                <div className="table-footer">
                  Showing {filtered.length} of {db.products.length} products{" "}
                  <span>Stock updates automatically with each transaction</span>
                </div>
              </section>
            </>
          )}
          {page === "Sales" && (
            <section className="panel">
              <div className="table-toolbar">
                <SearchBox
                  value={search}
                  onChange={setSearch}
                  placeholder="Search customer or invoice…"
                />
                <span className="subtle">
                  {db.sales.length} completed sales
                </span>
              </div>
              <SalesTable
                sales={[...db.sales]
                  .reverse()
                  .filter((s) =>
                    (s.customer + " INV-" + s.id)
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  )}
                onInvoice={(r) => open("invoice", { record: r })}
              />
            </section>
          )}
          {page === "Purchases" && (
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <h2>Purchase history</h2>
                  <p>Received stock and supplier orders</p>
                </div>
                <span className="count">{db.purchases.length}</span>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Purchase</th>
                      <th>Supplier</th>
                      <th>Date</th>
                      <th>Items received</th>
                      <th>Total cost</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...db.purchases].reverse().map((p) => (
                      <tr key={p.id}>
                        <td className="invoice-link">
                          PO-{String(p.id).slice(-6)}
                        </td>
                        <td>
                          {db.suppliers.find((s) => s.id === p.supplier)
                            ?.name || "Supplier"}
                        </td>
                        <td>{fmtDate(p.date)}</td>
                        <td>
                          {p.items.reduce((s, i) => s + i.quantity, 0)} units
                        </td>
                        <td className="price">{rs(p.total)}</td>
                        <td>
                          <span className="badge good">
                            <i />
                            Received
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {page === "Suppliers" && (
            <>
              <SearchBox
                value={search}
                onChange={setSearch}
                placeholder="Search suppliers…"
              />
              <div className="supplier-grid">
                {db.suppliers
                  .filter((s) =>
                    (s.name + " " + s.contact)
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  )
                  .map((s, i) => (
                    <section className="panel supplier-card" key={s.id}>
                      <div className="supplier-head">
                        <div className="supplier-icon">
                          <Truck size={24} />
                        </div>
                        <span className="badge good">Active partner</span>
                      </div>
                      <h2>{s.name}</h2>
                      <p>{s.category}</p>
                      <dl>
                        <dt>Contact</dt>
                        <dd>{s.contact}</dd>
                        <dt>Email</dt>
                        <dd>
                          <a href={"mailto:" + s.email}>{s.email}</a>
                        </dd>
                        <dt>Phone</dt>
                        <dd>{s.phone}</dd>
                      </dl>
                      <div className="supplier-foot">
                        <span>
                          {
                            db.products.filter((p) => p.supplier === s.id)
                              .length
                          }{" "}
                          products supplied
                        </span>
                        <button
                          className="text-button"
                          onClick={() => open("purchase", { supplier: s.id })}
                        >
                          New purchase
                        </button>
                      </div>
                    </section>
                  ))}
              </div>
            </>
          )}
          {page === "Team" && (
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <h2>Your team</h2>
                  <p>Owners manage the business. Staff manage sales.</p>
                </div>
                <span className="count">{db.team.length} members</span>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Team member</th>
                      <th>Email</th>
                      <th>Role</th>
                      <th>Access</th>
                      <th>Account</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.team.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <div className="product-cell">
                            <div className="avatar">
                              {u.name
                                .split(" ")
                                .map((s) => s[0])
                                .join("")
                                .slice(0, 2)}
                            </div>
                            <strong>{u.name}</strong>
                          </div>
                        </td>
                        <td>{u.email}</td>
                        <td>
                          <span
                            className={
                              "badge " +
                              (u.role === "owner" ? "good" : "neutral")
                            }
                          >
                            {u.role === "owner" ? "Owner" : "Staff"}
                          </span>
                        </td>
                        <td>
                          {u.role === "owner"
                            ? "Full workspace access"
                            : "Inventory viewing & sales"}
                        </td>
                        <td>
                          {u.role === "owner" ? (
                            <span className="badge good">Active</span>
                          ) : (
                            <button
                              className="button account-toggle"
                              onClick={async () => {
                                try {
                                  if (API) {
                                    await request(
                                      `/users/${u.id}/status`,
                                      "PUT",
                                      { active: u.active === false },
                                    );
                                    await refresh();
                                  } else
                                    update((d) => {
                                      d.team = d.team.map((t) =>
                                        t.id === u.id
                                          ? { ...t, active: t.active === false }
                                          : t,
                                      );
                                      return d;
                                    });
                                  setToast(
                                    u.active === false
                                      ? "Staff account enabled"
                                      : "Staff account disabled",
                                  );
                                } catch (e) {
                                  setToast(e.message);
                                }
                              }}
                            >
                              {u.active === false
                                ? "Enable account"
                                : "Disable account"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="info-note">
                <ShieldCheck size={17} />
                {API
                  ? "Passwords are hashed; access is checked by the server."
                  : "Demo roles preview the experience. Real authentication is included in the FastAPI backend."}
              </div>
            </section>
          )}
          {page === "Stock history" && owner && (
            <StockLedger api={API} request={request} db={db} />
          )}
          {page === "Settings" && (
            <section className="panel settings-panel">
              <h2>Workspace details</h2>
              <p>The details that appear on your invoices.</p>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  let business = new FormData(e.currentTarget).get("business");
                  try {
                    if (API) {
                      await request("/settings", "PUT", { business });
                      await refresh();
                    } else update((d) => ({ ...d, business }));
                    setToast("Workspace settings saved");
                  } catch (e) {
                    setToast(e.message);
                  }
                }}
              >
                <label>
                  Business name
                  <input
                    name="business"
                    defaultValue={db.business}
                    required
                    disabled={!owner}
                  />
                </label>
                <label>
                  Currency
                  <input value="PKR — Pakistani Rupee" disabled readOnly />
                </label>
                {owner && (
                  <button className="button primary">
                    Save changes <Check size={16} />
                  </button>
                )}
              </form>
              <PasswordPanel
                api={API}
                request={request}
                onChanged={() => {
                  sessionStorage.removeItem("stockroom-token");
                  setToken("");
                  setLoaded(false);
                  setToast("Password updated. Sign in again.");
                }}
              />
              {owner && (
                <IntegrationPanel
                  api={API}
                  request={request}
                  setToast={setToast}
                />
              )}
              <div className="settings-divider" />
              <h2>{API ? "Connected workspace" : "About this demo"}</h2>
              <p>
                {API
                  ? "Connected to your FastAPI and PostgreSQL backend."
                  : "Explore the full workflow using sample data. Changes stay in this browser. Owner/staff switching is a preview, not account security."}
              </p>
              {!API && (
                <button className="button" onClick={() => open("reset")}>
                  Reset demo data
                </button>
              )}
            </section>
          )}
        </div>
      </main>
      {toast && (
        <div className="toast">
          <Check size={17} />
          {toast}
          <button
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {modal && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModal(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={
              modal.type === "invoice" ? "Invoice" : `New ${modal.type}`
            }
            className={
              "modal " +
              (["sale", "purchase"].includes(modal.type) ? "wide" : "") +
              " " +
              (modal.type === "invoice" ? "invoice-modal" : "")
            }
          >
            <div className="modal-heading">
              <div>
                <span className="eyebrow">STOCKROOM WORKSPACE</span>
                <h2>
                  {
                    {
                      product: modal.product ? "Edit product" : "Add a product",
                      sale: "New sale",
                      purchase: "Receive a purchase",
                      supplier: "Add a supplier",
                      team: "Add a staff member",
                      invoice: "Sales invoice",
                      guide: "A place for everything.",
                      reset: "Start fresh?",
                    }[modal.type]
                  }
                </h2>
              </div>
              <button
                className="icon-button close"
                aria-label="Close dialog"
                onClick={() => setModal(null)}
              >
                <X size={20} />
              </button>
            </div>
            {["product", "supplier", "team", "sale", "purchase"].includes(
              modal.type,
            ) && (
              <form onSubmit={save}>
                {modal.type === "product" && (
                  <div className="form-grid">
                    <label className="span2">
                      Product name
                      <input
                        autoFocus
                        name="name"
                        defaultValue={modal.product?.name}
                        required
                        maxLength={120}
                      />
                    </label>
                    <label>
                      SKU
                      <input
                        name="sku"
                        defaultValue={modal.product?.sku}
                        required
                        maxLength={40}
                      />
                    </label>
                    <label>
                      Category
                      <input
                        name="category"
                        list="categories"
                        defaultValue={modal.product?.category || "Electronics"}
                        required
                      />
                      <datalist id="categories">
                        {categories.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </datalist>
                    </label>
                    <label>
                      Selling price (PKR)
                      <input
                        name="price"
                        type="number"
                        min="1"
                        step="1"
                        defaultValue={modal.product?.price}
                        required
                      />
                    </label>
                    <label>
                      Cost price (PKR)
                      <input
                        name="cost"
                        type="number"
                        min="0"
                        step="1"
                        defaultValue={modal.product?.cost}
                        required
                      />
                    </label>
                    <label>
                      {modal.product
                        ? "Current stock (use purchases to restock)"
                        : "Opening stock"}
                      <input
                        name="stock"
                        type="number"
                        min="0"
                        step="1"
                        defaultValue={modal.product?.stock || 0}
                        required
                        readOnly={!!modal.product}
                      />
                    </label>
                    <label>
                      Low stock threshold
                      <input
                        name="min"
                        type="number"
                        min="0"
                        defaultValue={modal.product?.min ?? 10}
                        required
                      />
                    </label>
                    <label className="span2">
                      Supplier
                      <select
                        aria-label="Supplier"
                        name="supplier"
                        defaultValue={
                          modal.product?.supplier || db.suppliers[0]?.id
                        }
                        required
                      >
                        {db.suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
                {modal.type === "supplier" && (
                  <div className="form-grid">
                    <label className="span2">
                      Company name
                      <input name="name" required autoFocus />
                    </label>
                    <label>
                      Contact person
                      <input name="contact" required />
                    </label>
                    <label>
                      Category
                      <input name="category" required />
                    </label>
                    <label className="span2">
                      Email
                      <input name="email" type="email" required />
                    </label>
                    <label className="span2">
                      Phone
                      <input name="phone" type="tel" required />
                    </label>
                  </div>
                )}
                {modal.type === "team" && (
                  <>
                    <div className="form-grid">
                      <label className="span2">
                        Full name
                        <input name="name" required autoFocus />
                      </label>
                      <label className="span2">
                        Email
                        <input name="email" type="email" required />
                      </label>
                      {API && (
                        <label className="span2">
                          Temporary password
                          <input
                            name="password"
                            type="password"
                            minLength="10"
                            required
                          />
                        </label>
                      )}
                    </div>
                    <div className="info-note">
                      <ShieldCheck size={18} />
                      Staff can view products, record sales and print invoices.
                    </div>
                  </>
                )}
                {["sale", "purchase"].includes(modal.type) && (
                  <>
                    <div className="form-grid">
                      {modal.type === "sale" ? (
                        <>
                          <label>
                            Customer name
                            <input
                              name="customer"
                              placeholder="Walk-in customer"
                              defaultValue="Walk-in customer"
                              required
                            />
                          </label>
                          <label>
                            Payment method
                            <select aria-label="Payment method" name="payment">
                              <option>Cash</option>
                              <option>Bank transfer</option>
                              <option>Card</option>
                            </select>
                          </label>
                        </>
                      ) : (
                        <label className="span2">
                          Supplier
                          <select
                            aria-label="Supplier"
                            name="supplier"
                            required
                            value={modal.supplier || db.suppliers[0]?.id || ""}
                            onChange={(e) => {
                              setModal({ ...modal, supplier: +e.target.value });
                              setCart([]);
                            }}
                          >
                            {db.suppliers.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                    <label className="add-product-label">
                      Add products
                      <select
                        aria-label="Add products"
                        value=""
                        onChange={(e) => addCart(e.target.value)}
                      >
                        <option value="">Select a product to add…</option>
                        {db.products
                          .filter(
                            (p) =>
                              !cart.some((c) => c.id === p.id) &&
                              (modal.type === "purchase"
                                ? p.supplier ===
                                  (modal.supplier || db.suppliers[0]?.id)
                                : p.stock > 0),
                          )
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} · {p.stock} in stock · Rs.{" "}
                              {money(modal.type === "sale" ? p.price : p.cost)}
                            </option>
                          ))}
                      </select>
                    </label>
                    <div className="cart">
                      {!cart.length ? (
                        <Empty
                          title="Your order starts here"
                          text="Select a product above to add it to this order."
                        />
                      ) : (
                        cart.map((c) => {
                          let p = db.products.find((p) => p.id === c.id);
                          return (
                            <div className="cart-row" key={c.id}>
                              <Thumb product={p} small />
                              <div className="cart-name">
                                <strong>{p.name}</strong>
                                <small>
                                  {rs(modal.type === "sale" ? p.price : p.cost)}{" "}
                                  each
                                </small>
                              </div>
                              <input
                                aria-label={"Quantity for " + p.name}
                                type="number"
                                min="1"
                                max={modal.type === "sale" ? p.stock : 100000}
                                value={c.quantity}
                                onChange={(e) =>
                                  setCart(
                                    cart.map((i) =>
                                      i.id === c.id
                                        ? {
                                            ...i,
                                            quantity: Math.max(
                                              1,
                                              Math.floor(+e.target.value),
                                            ),
                                          }
                                        : i,
                                    ),
                                  )
                                }
                              />
                              <strong>
                                {rs(
                                  c.quantity *
                                    (modal.type === "sale" ? p.price : p.cost),
                                )}
                              </strong>
                              <button
                                type="button"
                                className="icon-button"
                                aria-label={"Remove " + p.name}
                                onClick={() =>
                                  setCart(cart.filter((i) => i.id !== c.id))
                                }
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                    <div className="order-total">
                      <span>
                        Total amount <small>PKR</small>
                      </span>
                      <b>
                        {rs(
                          cart.reduce(
                            (s, c) =>
                              s +
                              c.quantity *
                                (modal.type === "sale"
                                  ? db.products.find((p) => p.id === c.id).price
                                  : db.products.find((p) => p.id === c.id)
                                      .cost),
                            0,
                          ),
                        )}
                      </b>
                    </div>
                    <div className="info-note">
                      <ShieldCheck size={17} />
                      {modal.type === "sale"
                        ? "Stock is checked again when you complete this sale."
                        : "Receiving a purchase adds these units to your inventory."}
                    </div>
                  </>
                )}
                {error && (
                  <p className="error">
                    <AlertTriangle size={16} />
                    {error}
                  </p>
                )}
                <div className="modal-actions">
                  <button
                    className="button"
                    type="button"
                    onClick={() => setModal(null)}
                  >
                    Cancel
                  </button>
                  <button className="button primary" disabled={busy}>
                    {busy
                      ? "Saving…"
                      : {
                          sale: "Complete sale",
                          purchase: "Receive stock",
                          product: "Save product",
                          supplier: "Save supplier",
                          team: "Create staff account",
                        }[modal.type]}
                    <Check size={16} />
                  </button>
                </div>
              </form>
            )}
            {modal.type === "invoice" && (
              <>
                <div className="printable">
                  <div className="invoice-brand">
                    <Logo />
                    <span>PAID</span>
                  </div>
                  <h2>{db.business}</h2>
                  <div className="invoice-meta">
                    <div>
                      <small>BILL TO</small>
                      <strong>{modal.record.customer}</strong>
                    </div>
                    <div>
                      <strong>INV-{String(modal.record.id)}</strong>
                      <span>{fmtDate(modal.record.date)}</span>
                    </div>
                  </div>
                  <table>
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Qty</th>
                        <th>Unit price</th>
                        <th>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {modal.record.items.map((i, j) => (
                        <tr key={j}>
                          <td>{i.name}</td>
                          <td>{i.quantity}</td>
                          <td>{money(i.price)}</td>
                          <td>{money(i.price * i.quantity)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="order-total">
                    <span>Total paid</span>
                    <b>{rs(modal.record.total)}</b>
                  </div>
                  <p className="invoice-thanks">
                    Payment: {modal.record.payment} · Served by{" "}
                    {modal.record.staff}
                    <br />
                    Thank you for shopping with us.
                  </p>
                </div>
                <div className="modal-actions">
                  <button className="button" onClick={() => setModal(null)}>
                    Done
                  </button>
                  <button
                    className="button primary"
                    onClick={() => window.print()}
                  >
                    <Printer size={16} /> Print invoice
                  </button>
                </div>
              </>
            )}
            {modal.type === "guide" && (
              <>
                <p className="guide-intro">
                  A simple rhythm for a well-run store.
                </p>
                {[
                  [
                    "01",
                    "Stock your shelves",
                    "Add products and suppliers in Inventory. Set a reorder level so nothing catches you off guard.",
                  ],
                  [
                    "02",
                    "Make your first sale",
                    "Build an order, complete the sale and print the invoice. Stock adjusts as you go.",
                  ],
                  [
                    "03",
                    "See the bigger picture",
                    "Follow revenue and top sellers in Overview. Receive purchases to restock.",
                  ],
                ].map(([n, t, d]) => (
                  <div className="guide-row" key={n}>
                    <b>{n}</b>
                    <div>
                      <strong>{t}</strong>
                      <p>{d}</p>
                    </div>
                  </div>
                ))}
                <div className="modal-actions">
                  <button
                    className="button primary"
                    onClick={() => {
                      setModal(null);
                      go("Inventory");
                    }}
                  >
                    Explore inventory
                  </button>
                </div>
              </>
            )}
            {modal.type === "reset" && (
              <>
                <p>
                  This removes changes in this browser and restores the original
                  sample products and sales.
                </p>
                <div className="modal-actions">
                  <button className="button" onClick={() => setModal(null)}>
                    Keep my changes
                  </button>
                  <button
                    className="button primary"
                    onClick={() => {
                      setDb(initial());
                      setModal(null);
                      setToast("Demo data restored");
                    }}
                  >
                    Reset demo
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
function Logo() {
  return (
    <div className="logo">
      <div className="logo-mark">
        <Box size={23} strokeWidth={1.65} />
      </div>
      <span>
        stockroom<span className="logo-period">.</span>
      </span>
    </div>
  );
}
function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className="search-box">
      <Search size={17} />
      <input
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      {value && (
        <button onClick={() => onChange("")} aria-label="Clear search">
          <X size={14} />
        </button>
      )}
    </div>
  );
}
function Empty({ title, text }) {
  return (
    <div className="empty">
      <Package size={29} strokeWidth={1} />
      <strong>{title}</strong>
      <span>{text}</span>
    </div>
  );
}
function StockBadge({ p }) {
  return (
    <span
      className={
        "badge " +
        (p.stock === 0 ? "neutral" : p.stock <= p.min ? "warning" : "good")
      }
    >
      <i />
      {p.stock === 0
        ? "Out of stock"
        : p.stock <= p.min
          ? "Low stock"
          : "In stock"}
    </span>
  );
}
function Stat({ title, icon: I, value, detail, accent, warning, onClick }) {
  return (
    <div
      className={
        "stat " + (accent ? "accent " : "") + (warning ? "warning-stat" : "")
      }
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => onClick && e.key === "Enter" && onClick()}
    >
      <div className="stat-top">
        <span>{title}</span>
        <I size={18} />
      </div>
      <div className="stat-value">{value}</div>
      <div className="stat-detail">
        {accent && (
          <span className="stat-pill">
            <Check size={11} />
          </span>
        )}
        {warning && <span className="amber-dot" />}
        {detail}
      </div>
    </div>
  );
}
function RevenueChart({ data }) {
  const max = Math.max(...data.map((d) => d.value), 1000);
  const top = Math.ceil(max / 10000) * 10000;
  const width = 650,
    height = 194;
  const points = data.map((d, i) => [
    i * (width / (data.length - 1 || 1)),
    height - (d.value / top) * height,
  ]);
  let line = points.map((p) => p.join(",")).join(" ");
  return (
    <div className="revenue-chart">
      <div className="y-axis">
        {[1, 0.75, 0.5, 0.25, 0].map((n) => (
          <span key={n}>{money((top * n) / 1000)}k</span>
        ))}
      </div>
      <div className="plot">
        <svg
          viewBox={`-5 -8 ${width + 10} ${height + 16}`}
          preserveAspectRatio="none"
          role="img"
          aria-label="Daily sales revenue"
        >
          <defs>
            <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#91b8a7" stopOpacity=".35" />
              <stop offset="100%" stopColor="#e3eee7" stopOpacity=".1" />
            </linearGradient>
          </defs>
          {[0, 0.25, 0.5, 0.75, 1].map((n) => (
            <line
              key={n}
              x1="0"
              x2={width}
              y1={height * n}
              y2={height * n}
              stroke="#e8ebe5"
              strokeDasharray="3 4"
            />
          ))}
          <polygon
            points={`0,${height} ${line} ${width},${height}`}
            fill="url(#area)"
          />
          <polyline
            points={line}
            fill="none"
            stroke="#326d58"
            strokeWidth="2.7"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
          {points.map(([x, y], i) => (
            <g key={i}>
              <circle
                cx={x}
                cy={y}
                r={data.length > 7 ? 2 : 3.5}
                fill="#fff"
                stroke="#326d58"
                strokeWidth="2"
              >
                <title>
                  {data[i].label}: PKR {money(data[i].value)}
                </title>
              </circle>
            </g>
          ))}
        </svg>
        <div className="x-axis">
          {data
            .filter(
              (_, i) =>
                data.length <= 7 || i % 5 === 0 || i === data.length - 1,
            )
            .map((d, i) => (
              <span key={i}>{d.label}</span>
            ))}
        </div>
      </div>
    </div>
  );
}
function Donut({ products }) {
  const n = products.length || 1;
  let a = (products.filter((p) => p.stock > p.min).length / n) * 100,
    b =
      (products.filter((p) => p.stock > 0 && p.stock <= p.min).length / n) *
      100;
  return (
    <div className="donut-wrap">
      <div
        className="donut"
        style={{
          background: `conic-gradient(from -90deg,#1c5b4c 0% ${a}%,#d8a866 ${a}% ${a + b}%,#dce3de ${a + b}% 100%)`,
        }}
      >
        <div>
          <strong>{products.length}</strong>
          <span>Total products</span>
        </div>
      </div>
    </div>
  );
}
function SalesTable({ sales, onInvoice, compact }) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Invoice</th>
            <th>Customer</th>
            {!compact && <th>Date</th>}
            <th>Amount</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {sales.map((s) => (
            <tr key={s.id}>
              <td>
                <button className="invoice-link" onClick={() => onInvoice(s)}>
                  INV-{String(s.id)}
                </button>
              </td>
              <td>
                <div className="customer-cell">
                  <span className="customer-avatar">
                    {s.customer
                      .split(" ")
                      .map((n) => n[0])
                      .join("")
                      .slice(0, 2)}
                  </span>
                  {s.customer}
                </div>
              </td>
              {!compact && <td>{fmtDate(s.date)}</td>}
              <td className="price">{rs(s.total)}</td>
              <td>
                <span className="badge good">
                  <i />
                  Completed
                </span>
              </td>
              <td>
                <button
                  className="icon-button"
                  title="View invoice"
                  onClick={() => onInvoice(s)}
                >
                  <Receipt size={16} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!sales.length && (
        <Empty
          title="No sales found"
          text="Create a new sale or try another search."
        />
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
