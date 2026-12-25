CREATE TABLE IF NOT EXISTS users (
 id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('owner','staff'))
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id),
 expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '12 hours')
);
CREATE TABLE IF NOT EXISTS login_attempts (
 email TEXT PRIMARY KEY, attempts INT NOT NULL DEFAULT 0, window_start TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS suppliers (
 id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL, category TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
 id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, sku TEXT NOT NULL, category TEXT NOT NULL,
 price BIGINT NOT NULL CHECK(price > 0), cost BIGINT NOT NULL CHECK(cost >= 0),
 stock INT NOT NULL CHECK(stock >= 0), min INT NOT NULL CHECK(min >= 0),
 supplier BIGINT NOT NULL REFERENCES suppliers(id), icon TEXT NOT NULL DEFAULT 'bag', color TEXT NOT NULL DEFAULT '#e5e9e2'
);
CREATE UNIQUE INDEX IF NOT EXISTS products_sku_ci ON products(lower(sku));
CREATE TABLE IF NOT EXISTS orders (
 id BIGSERIAL PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('sale','purchase')),
 date TIMESTAMPTZ NOT NULL DEFAULT now(), customer TEXT,
 supplier BIGINT REFERENCES suppliers(id), payment TEXT,
 total BIGINT NOT NULL CHECK(total >= 0), staff_id BIGINT NOT NULL REFERENCES users(id), staff TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS order_items (
 id BIGSERIAL PRIMARY KEY, order_id BIGINT NOT NULL REFERENCES orders(id),
 product_id BIGINT NOT NULL REFERENCES products(id), name TEXT NOT NULL, sku TEXT NOT NULL,
 quantity INT NOT NULL CHECK(quantity > 0), price BIGINT NOT NULL CHECK(price >= 0)
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items(order_id);
CREATE INDEX IF NOT EXISTS orders_date_idx ON orders(date);
CREATE TABLE IF NOT EXISTS settings (id INT PRIMARY KEY CHECK(id=1), business TEXT NOT NULL);
INSERT INTO settings(id,business) VALUES (1,'Stockroom Store') ON CONFLICT DO NOTHING;
