ALTER TABLE users ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
CREATE TABLE IF NOT EXISTS order_requests (
 user_id BIGINT NOT NULL REFERENCES users(id), request_key TEXT NOT NULL,
 request_hash TEXT NOT NULL, order_id BIGINT NOT NULL REFERENCES orders(id),
 PRIMARY KEY(user_id,request_key)
);
CREATE TABLE IF NOT EXISTS stock_movements (
 id BIGSERIAL PRIMARY KEY, product_id BIGINT NOT NULL REFERENCES products(id),
 delta INT NOT NULL, balance INT NOT NULL CHECK(balance>=0),
 reason TEXT NOT NULL, order_id BIGINT REFERENCES orders(id),
 user_id BIGINT NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS movement_product_idx ON stock_movements(product_id,id);
CREATE TABLE IF NOT EXISTS event_outbox (
 id UUID PRIMARY KEY, event_type TEXT NOT NULL, payload JSONB NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','delivered','dead')),
 attempts INT NOT NULL DEFAULT 0, next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 last_error TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), delivered_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS pending_event_idx ON event_outbox(next_attempt_at) WHERE status='pending';
