"""Versioned migrations with checksums and an advisory lock for concurrent startups."""

import hashlib
from pathlib import Path


def migrate(conn):
    conn.execute("SELECT pg_advisory_xact_lock(728491602)")
    conn.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations(version TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())"
    )
    for path in sorted(Path(__file__).with_name("migrations").glob("*.sql")):
        sql = path.read_text()
        checksum = hashlib.sha256(sql.encode()).hexdigest()
        existing = conn.execute(
            "SELECT checksum FROM schema_migrations WHERE version=%s", (path.name,)
        ).fetchone()
        if existing:
            if existing["checksum"] != checksum:
                raise RuntimeError("An applied migration was changed: " + path.name)
            continue
        conn.execute(sql)
        conn.execute(
            "INSERT INTO schema_migrations(version,checksum) VALUES(%s,%s)",
            (path.name, checksum),
        )
