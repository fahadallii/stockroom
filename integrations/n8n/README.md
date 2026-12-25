# Stockroom → n8n

The API stores events in the same database transaction as the sale or purchase. The worker delivers committed events asynchronously. API checkout succeeds even if n8n is unavailable.

## Connect your workflow

1. Import `stockroom-n8n.json` into n8n. It contains a Webhook node and a Code node that prepares the event title and message. It sends no email or external message by itself.
2. In the Webhook node, create/select a **Header Auth** credential with name `X-Stockroom-Secret`. Set its value to your `N8N_WEBHOOK_SECRET` from the local `.env` file.
3. Publish/activate the workflow. Copy its HTTPS **Production URL** into `N8N_WEBHOOK_URL` in `.env`.
4. Restart the API and worker using `docker compose up -d --force-recreate api worker`.
5. Complete a sale. Open Stockroom Settings to see queued/delivered events.
6. Connect your preferred notification action after the formatting node. Configure its credentials and recipient yourself.

Webhook events:

- `sale.completed`: order ID, total, PKR currency, staff name.
- `purchase.received`: order ID, total, PKR currency, staff name.
- `stock.low`: product ID, name, SKU, remaining stock, reorder threshold, order ID.

Delivery includes `X-Stockroom-Event-Id` (stable across retries), Header Auth using `X-Stockroom-Secret`, and an optional SHA-256 HMAC in `X-Stockroom-Signature` over the exact raw JSON request body. The imported workflow uses Header Auth; verify the HMAC yourself only if you add raw-body signature verification.

The receiver must deduplicate event IDs before a non-idempotent action. Delivery is **at least once**: if the receiver succeeds but the worker crashes before committing its acknowledgment, it will send the event again. The template leaves downstream side effects to your configured workflow rather than pretending to provide exactly-once email delivery.

Retries use exponential backoff up to one hour. After eight failed attempts the event is marked failed. Settings can requeue failed events. The worker does not follow redirects and requires HTTPS plus a secret of at least 16 characters. Delivery logs store only an HTTP status or error class; they omit credentials, webhook URL, response body, and customer details.

References:
- https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/
- https://docs.n8n.io/integrations/builtin/credentials/webhook/
