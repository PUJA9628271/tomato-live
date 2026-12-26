# Tomato Live Backend

Food delivery backend with order management, rider dispatch, live SSE tracking, signed idempotent payment webhooks, and AI support.

## Tech Stack
- Node.js (Express)
- Redis (GEOADD/GEORADIUS, atomic Lua scripts, sorted-set queue, Pub/Sub)

## Endpoints
- `GET /health`
- `GET /docs`
- `POST /auth/token`
- `POST /riders/ping`
- `POST /orders` (supports `Idempotency-Key`)
- `GET /orders/:id`
- `POST /dispatch/:orderId/offer`
- `POST /dispatch/:orderId/accept`
- `GET /orders/:id/stream` (SSE)
- `POST /webhooks/payment` (HMAC-SHA256 signed, idempotent `eventId`)
- `POST /support/ask`

## Run & Test
```bash
npm install
# copy .env.example to .env and set REDIS_URL, WEBHOOK_SECRET, BASE_URL
npm start
node --env-file=.env test.js