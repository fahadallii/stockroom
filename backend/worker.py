"""Deliver the transactional outbox to n8n, with at-least-once semantics."""

import hashlib
import hmac
import json
import logging
import os
import time
import httpx
from main import connect

log = logging.getLogger("stockroom.outbox")
MAX_ATTEMPTS = 8


def deliver_once(client=None):
    url = os.environ.get("N8N_WEBHOOK_URL", "")
    if not url:
        return False
    if not url.startswith("https://"):
        raise RuntimeError("N8N_WEBHOOK_URL must use HTTPS.")
    secret = os.environ.get("N8N_WEBHOOK_SECRET", "")
    if len(secret) < 16:
        raise RuntimeError("N8N_WEBHOOK_SECRET must contain at least 16 characters.")
    if client is None:
        with httpx.Client(timeout=10, follow_redirects=False) as transport:
            return deliver_once(transport)
    # A row lock keeps multiple worker processes from delivering the same event
    # concurrently. A crash after HTTP success but before commit may redeliver;
    # receivers must deduplicate the stable X-Stockroom-Event-Id.
    with connect() as conn:
        event = conn.execute(
            "SELECT * FROM event_outbox WHERE status='pending' AND next_attempt_at<=now() ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1"
        ).fetchone()
        if not event:
            return False
        body = json.dumps(
            event["payload"], sort_keys=True, separators=(",", ":")
        ).encode()
        headers = {
            "Content-Type": "application/json",
            "X-Stockroom-Secret": secret,
            "X-Stockroom-Event-Id": str(event["id"]),
            "X-Stockroom-Signature": hmac.new(
                secret.encode(), body, hashlib.sha256
            ).hexdigest(),
        }
        attempt = event["attempts"] + 1
        try:
            response = client.post(url, content=body, headers=headers)
            response.raise_for_status()
        except (httpx.HTTPError, ValueError) as exc:
            # Never persist the URL, response body, or credentials in error logs.
            code = getattr(getattr(exc, "response", None), "status_code", None)
            error = f"HTTP {code}" if code else type(exc).__name__
            conn.execute(
                "UPDATE event_outbox SET attempts=%s,status=%s,last_error=%s,next_attempt_at=now()+(%s*interval '1 second') WHERE id=%s",
                (
                    attempt,
                    "dead" if attempt >= MAX_ATTEMPTS else "pending",
                    error,
                    min(3600, 2**attempt * 5),
                    event["id"],
                ),
            )
        else:
            conn.execute(
                "UPDATE event_outbox SET attempts=%s,status='delivered',delivered_at=now(),last_error=NULL WHERE id=%s",
                (attempt, event["id"]),
            )
    return True


def main():
    logging.basicConfig(level=logging.INFO)
    with httpx.Client(timeout=10, follow_redirects=False) as client:
        while True:
            try:
                if not deliver_once(client):
                    time.sleep(3)
            except Exception:
                log.error("Outbox worker encountered an error; retrying in 10 seconds.")
                time.sleep(10)


if __name__ == "__main__":
    main()
