"""Transactional outbox: enqueue inside the same transaction as stock changes."""

import uuid
from psycopg.types.json import Jsonb


def enqueue(conn, event_type, payload):
    event_id = str(uuid.uuid4())
    envelope = {"event_id": event_id, "event_type": event_type, "data": payload}
    conn.execute(
        "INSERT INTO event_outbox(id,event_type,payload) VALUES(%s,%s,%s)",
        (event_id, event_type, Jsonb(envelope)),
    )
    return event_id
