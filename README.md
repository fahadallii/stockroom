# Stockroom — Inventory & Sales

React/Vite + FastAPI + PostgreSQL, with an asynchronous n8n notification worker. One store, whole PKR prices, owner/staff accounts.

## Start the whole application

Install Node.js 22+ and Docker Desktop. Unzip this project, open a terminal in its folder, then run:

```bash
npm run start:full
```

The setup script generates `.env` with unique database, owner, and webhook credentials and prints the owner email/password on first setup. Docker builds and starts PostgreSQL, FastAPI, the React frontend served by Nginx, and the notification worker.

Open **http://localhost:8080**. Use the generated owner credentials. Add a supplier, then add products and start selling. The connected app starts empty; it does not import demo business records.

For a later startup, run the same command; existing `.env` and database records are preserved. Stop with `docker compose down`. The database persists in its named Docker volume. Back up that database before removing Docker volumes.

To choose the initial owner email/name yourself, copy `.env.example` to `.env`, set the credentials, then run `docker compose up --build`. The owner password requires at least 10 characters. DB_PASSWORD must be URL-safe. Existing owner credentials are never overwritten on restart. Owners and staff can change their own password in Settings; doing so revokes all of their sessions.

## Included workflows

- Products: unique case-insensitive SKUs, categories, prices/costs, supplier assignments, opening stock, low-stock thresholds, search/filter and CSV export.
- Sales: multi-item checkout, authoritative server pricing, automatic stock deductions, persistent invoices and printable receipts.
- Purchases: receive products from their assigned supplier and increase stock atomically.
- Dashboard: revenue/date ranges, order counts, inventory health, low-stock alerts and top-selling products.
- Team: owner creates staff accounts; staff can view products and record sales. Owner can disable/enable staff accounts; disabling revokes existing sessions.
- Stock history: permanent opening-stock and transaction entries, including deltas, resulting balances, time, order, and team member.
- Settings: store name, password change, n8n delivery status, failed-event retries and workflow download.
- Authentication: salted scrypt password hashes, hashed random 12-hour session tokens, server-enforced roles, persistent login throttling and logout revocation.
- Reliability: versioned/checksummed SQL migrations, order idempotency keys, transactional notification outbox and a worker with exponential retry/backoff.

## Demo versus connected app

The [web app demo](https://stockroom-platform.vercel.app) is protected by Vercel Authentication; access requires signing in to the Vercel team. It uses browser-local sample records and a demo role switcher. It does not run the Python API or host a PostgreSQL database. Data at that link is not shared across devices and the role switcher is not security.

The Docker app is the connected application. Its frontend calls the API via same-origin `/api` through Nginx; there is no CORS dependency during normal Docker use. API permissions and PostgreSQL transactions enforce the business rules. The browser refreshes shared state every 15 seconds and when it regains focus; checkout always rechecks current server stock.

FastAPI and PostgreSQL need suitable external hosting to put the connected version online. No production PostgreSQL connection was provided, so a public/shared connected app has not been deployed. The frontend, API, worker and database remain deployable from this source. Use HTTPS for any internet deployment and expose the frontend through a suitable reverse proxy. Do not use the disposable test database for business records.

## Why competing sales cannot oversell

Each sale or purchase is one PostgreSQL transaction:

1. Normalize and aggregate repeated product lines.
2. For requests with `Idempotency-Key`, acquire a transaction advisory lock scoped to user and key. Return the original invoice on an identical retry, or HTTP 409 if the payload differs.
3. Lock product rows in ascending ID order with `SELECT ... FOR UPDATE`.
4. Validate available stock and supplier assignments. Prices come from the database, never from the browser.
5. Update stock, insert invoice/line snapshots, write stock-movement records and queue notification events.
6. Commit everything together, or roll back everything on failure.

With five units remaining, two requests for four units should produce one successful invoice, one HTTP 409 and one unit remaining. `CHECK(stock >= 0)` adds a database invariant. Metadata edits never overwrite stock. A network failure after commit is safe to retry from the same open checkout: its stable retry key returns the original invoice without another stock deduction.

The client must preserve an idempotency key for retries. External clients should supply their own unique key per logical order. Requests without a key remain supported for compatibility but do not deduplicate retries.

## n8n notifications

The worker is included and starts with the rest of the application. Delivery stays disabled until you set your production HTTPS webhook and shared secret. No n8n endpoint, email recipient or provider credentials were provided or invented.

Import `integrations/n8n/stockroom-n8n.json` into n8n and follow [the integration guide](integrations/n8n/README.md). The template authenticates incoming events and prepares notification text. Connect the downstream email/chat action with your own credentials and recipient.

The queue uses at-least-once delivery, stable event IDs, up to eight attempts and exponential backoff. The receiver must deduplicate IDs before side effects. A sale is not rolled back when n8n is unavailable. Failed events can be requeued from Settings.

## Run tests against PostgreSQL

The test profile creates a separate disposable PostgreSQL database. It never uses the business database.

```bash
npm run setup
# --exit-code-from propagates the test result; --abort-on-container-exit stops test services.
docker compose --profile test up --build --abort-on-container-exit --exit-code-from tests tests
```

For an already running disposable PostgreSQL database:

```bash
pip install -r backend/requirements.txt
# Set TEST_DATABASE_URL to that disposable database, then:
python -m pytest -q backend
```

**Tests truncate application tables. Never use your business DATABASE_URL as TEST_DATABASE_URL.** Integration tests include concurrent competing sales, concurrent identical retries, stock rollback, server-side pricing, repeat lines, retry key conflicts, purchases, stock history, low-stock events, stale edits, staff access, disabled accounts, password changes, session revocation, migration reapplication and mocked webhook retry/delivery. `.github/workflows/ci.yml` runs the suite with a PostgreSQL service when this source is pushed to GitHub.

Verification in this environment: production frontend build and eight database-independent tests passed. The 23 PostgreSQL integration cases are included but were skipped because no database socket is available locally. Uploading the source to a separate Vercel test environment was blocked by automatic approval review; no source was uploaded there. These database integration tests are not claimed to pass.

## Development

Frontend demo:

```bash
npm ci
npm run dev
```

FastAPI:

```bash
pip install -r backend/requirements.txt
# Set DATABASE_URL and initial OWNER_PASSWORD/OWNER_EMAIL, then:
uvicorn main:app --app-dir backend --reload
```

Set `VITE_API_URL=http://localhost:8000` in `.env.local` to connect Vite to the API. Restart Vite after changing it. Set `CORS_ORIGINS` to the frontend origin; defaults include localhost:5173 and localhost:8080. Docker uses `/api` instead. API docs are at http://localhost:8000/docs in Docker.

Database migrations under `backend/migrations` are applied at API startup with a migration advisory lock and SHA-256 checksums. Never edit an applied migration; append another numbered SQL file instead. Migration 002 starts the movement audit for new operations; it does not fabricate past movement history for an existing store.

Prices are whole PKR with no built-in tax, refunds, multi-store tenancy or payment processing. This is the requested inventory/sales application; those are separate extensions. Use regular PostgreSQL backups and HTTPS before storing live business data.

References: [PostgreSQL row locking](https://www.postgresql.org/docs/17/explicit-locking.html), [advisory locks](https://www.postgresql.org/docs/17/functions-admin.html), [FastAPI](https://fastapi.tiangolo.com/), [n8n Webhook](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/).
