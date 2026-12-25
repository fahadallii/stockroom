import React, { useEffect, useState } from "react";
import {
  RefreshCw,
  Download,
  ShieldCheck,
  LockKeyhole,
  Workflow,
} from "lucide-react";
import { money } from "./data";

const date = (d) =>
  new Date(d).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });

export function StockLedger({ api, request, db }) {
  const [rows, setRows] = useState([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [query, setQuery] = useState("");
  async function load() {
    setLoading(true);
    setError("");
    try {
      setRows(
        api
          ? await request("/stock-movements")
          : (db.movements || []).slice().reverse(),
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, []);
  const visible = rows.filter((r) =>
    (r.name + " " + r.sku + " " + r.reason)
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  function download() {
    const cols = [
      "Date",
      "Product",
      "SKU",
      "Change",
      "Balance",
      "Reason",
      "Staff",
    ];
    let csv = [
      cols,
      ...visible.map((r) => [
        date(r.created_at),
        r.name,
        r.sku,
        r.delta,
        r.balance,
        r.reason,
        r.staff,
      ]),
    ]
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              String(
                typeof v === "string" && /^[=+@\-]/.test(v)
                  ? "'" + v
                  : (v ?? ""),
              ).replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\n");
    let url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    let a = document.createElement("a");
    a.href = url;
    a.download = "stockroom-stock-ledger.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Stock movement history</h2>
          <p>
            Opening balances, sales and received purchases. Latest 1,000
            movements.
          </p>
        </div>
        <div className="ledger-actions">
          <button className="button" onClick={load} disabled={loading}>
            <RefreshCw size={16} />
            {loading ? "Refreshing…" : "Refresh"}
          </button>
          <button className="button" onClick={download}>
            <Download size={16} />
            Export
          </button>
        </div>
      </div>
      <div className="table-toolbar">
        <input
          className="ledger-search"
          aria-label="Search stock history"
          placeholder="Search product, SKU or reason…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="subtle">{visible.length} movements</span>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Date & time</th>
              <th>Product</th>
              <th>Change</th>
              <th>Balance</th>
              <th>Reason</th>
              <th>Team member</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.id}>
                <td>{date(r.created_at)}</td>
                <td>
                  <strong>{r.name}</strong>
                  <small className="cell-meta">{r.sku}</small>
                </td>
                <td>
                  <span
                    className={"badge " + (r.delta >= 0 ? "good" : "warning")}
                  >
                    {r.delta > 0 ? "+" : ""}
                    {r.delta}
                  </span>
                </td>
                <td>{r.balance} units</td>
                <td>
                  {r.reason}
                  {r.order_id && (
                    <small className="cell-meta">Order #{r.order_id}</small>
                  )}
                </td>
                <td>{r.staff}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!loading && !rows.length && (
        <div className="empty">
          <ShieldCheck size={28} />
          <strong>Your stock history starts here</strong>
          <span>
            Each product creation, sale and received purchase adds a permanent
            movement record.
          </span>
        </div>
      )}
    </section>
  );
}

export function PasswordPanel({ api, request, onChanged }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  if (!api) return null;
  async function save(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    let form = new FormData(e.currentTarget);
    if (form.get("new_password") !== form.get("confirm_password")) {
      setError("New passwords do not match.");
      setBusy(false);
      return;
    }
    try {
      await request("/me/password", "PUT", {
        current_password: form.get("current_password"),
        new_password: form.get("new_password"),
      });
      onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="settings-divider" />
      <h2>
        <LockKeyhole size={18} />
        Account security
      </h2>
      <p>Changing your password signs you out on every device.</p>
      <form onSubmit={save}>
        <label>
          Current password
          <input
            name="current_password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        <label>
          New password
          <input
            name="new_password"
            type="password"
            minLength={10}
            maxLength={256}
            autoComplete="new-password"
            required
          />
        </label>
        <label>
          Confirm new password
          <input
            name="confirm_password"
            type="password"
            minLength={10}
            autoComplete="new-password"
            required
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="button primary" disabled={busy}>
          {busy ? "Updating…" : "Update password"}
        </button>
      </form>
    </>
  );
}

export function IntegrationPanel({ api, request, setToast }) {
  const [data, setData] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function load() {
    if (!api) return;
    setError("");
    try {
      setData(await request("/integrations/status"));
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => {
    load();
  }, []);
  async function retry() {
    setBusy(true);
    try {
      await request("/integrations/retry", "POST");
      await load();
      setToast("Failed events queued for another delivery attempt.");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="settings-divider" />
      <h2>
        <Workflow size={18} />
        n8n notifications
      </h2>
      <p>
        Send completed sales, purchase receipts and low-stock alerts to your
        automation workflow. Failed deliveries retry automatically.
      </p>
      <div className="integration-state">
        <span className={"badge " + (data?.configured ? "good" : "neutral")}>
          {data?.configured ? "Webhook connected" : "Not connected"}
        </span>
        <span>
          {api
            ? "Configure the production webhook and shared secret in your server environment."
            : "Connect the FastAPI backend to enable notification delivery."}
        </span>
      </div>
      <div className="integration-counts">
        {[
          ["pending", "Queued"],
          ["delivered", "Delivered"],
          ["dead", "Failed"],
        ].map(([key, label]) => (
          <div key={key}>
            <b>{data?.counts?.[key] || 0}</b>
            <span>{label}</span>
          </div>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="ledger-actions">
        <a className="button" href="/integrations/stockroom-n8n.json" download>
          <Download size={16} />
          Download n8n workflow
        </a>
        {api && (
          <>
            <button className="button" onClick={load}>
              Refresh status
            </button>
            <button
              className="button"
              onClick={retry}
              disabled={busy || !data?.counts?.dead}
            >
              {busy ? "Queuing…" : "Retry failed deliveries"}
            </button>
          </>
        )}
      </div>
      {data?.events?.length > 0 && (
        <ul className="event-list">
          {data.events.slice(0, 6).map((e) => (
            <li key={e.id}>
              <span>
                <strong>{e.event_type}</strong>
                <small>
                  {date(e.created_at)} · {e.attempts} attempts
                </small>
              </span>
              <span
                className={
                  "badge " +
                  (e.status === "delivered"
                    ? "good"
                    : e.status === "dead"
                      ? "warning"
                      : "neutral")
                }
              >
                {e.status}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="integration-help">
        Deliveries use a stable event ID. Your n8n workflow should deduplicate
        that ID before sending messages or making other changes.
      </p>
    </>
  );
}
