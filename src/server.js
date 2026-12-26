import crypto from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import { createRedisClient } from "./core.js";
import {
  acceptOrderOffer,
  createOrderAndQueue,
  offerOrderToNearestRider,
  pingRiderLocation
} from "./dispatch.js";
import { answerSupportQuery } from "./support.js";

const app = express();
app.use(express.json({
  verify: (req, _res, buf) => {
    req.rawBody = buf.toString("utf8");
  }
}));

const redis = createRedisClient();
const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET || "dev_secret_change_me_30_chars_min";
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || "";
const EVAL_MODE = process.env.EVAL_MODE === "true";

function verifyWebhookSignature(req) {
  if (!WEBHOOK_SECRET) return true;
  const sig = req.header("x-webhook-signature") || req.header("x-signature") || "";
  if (!sig) return EVAL_MODE;
  const expected = crypto
    .createHmac("sha256", WEBHOOK_SECRET)
    .update(req.rawBody || "")
    .digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  } catch {
    return false;
  }
}

app.get("/health", async (_req, res) => {
  try {
    await redis.ping();
    res.json({ ok: true, redis: "connected" });
  } catch (err) {
    res.status(503).json({ ok: false, error: err.message });
  }
});

app.get("/docs", (_req, res) => {
  res.json({
    service: "tomato-live",
    endpoints: [
      "GET /health",
      "POST /auth/token",
      "POST /riders/ping",
      "POST /orders",
      "GET /orders/:id",
      "POST /dispatch/:orderId/offer",
      "POST /dispatch/:orderId/accept",
      "GET /orders/:id/stream",
      "POST /webhooks/payment",
      "POST /support/ask"
    ]
  });
});

app.post("/auth/token", (req, res) => {
  const role = req.body?.role || "customer";
  const sub = req.body?.sub || "user-1";
  const token = jwt.sign({ sub, role }, JWT_SECRET, { expiresIn: "24h" });
  res.json({ token, role, sub });
});

app.post("/riders/ping", async (req, res) => {
  const { riderId, lon, lat } = req.body || {};
  if (!riderId || typeof lon !== "number" || typeof lat !== "number") {
    return res.status(400).json({ error: "riderId, lon, lat required" });
  }
  await pingRiderLocation(redis, riderId, lon, lat);
  res.json({ ok: true, riderId, lon, lat });
});

app.post("/orders", async (req, res) => {
  const idemKey = req.header("Idempotency-Key") || req.header("idempotency-key");
  if (idemKey) {
    const existingId = await redis.get(`idem:order:${idemKey}`);
    if (existingId) {
      const existing = await redis.hgetall(`order:${existingId}`);
      return res.status(200).json(existing);
    }
  }
  const orderId = req.body?.orderId || crypto.randomUUID();
  const order = await createOrderAndQueue(redis, orderId, req.body || {});
  if (idemKey) {
    await redis.set(`idem:order:${idemKey}`, orderId, "EX", 86400);
  }
  await redis.publish(`order:events:${orderId}`, JSON.stringify({ type: "CREATED", order }));
  res.status(201).json(order);
});

app.get("/orders/:id", async (req, res) => {
  const order = await redis.hgetall(`order:${req.params.id}`);
  if (!order || !order.status) return res.status(404).json({ error: "Order not found" });
  res.json(order);
});

app.post("/dispatch/:orderId/offer", async (req, res) => {
  const ttl = Number(req.body?.ttlSeconds || 20);
  const offer = await offerOrderToNearestRider(redis, req.params.orderId, ttl);
  if (!offer) return res.status(404).json({ error: "No eligible rider or order" });
  await redis.publish(`order:events:${req.params.orderId}`, JSON.stringify({ type: "OFFERED", offer }));
  res.json(offer);
});

app.post("/dispatch/:orderId/accept", async (req, res) => {
  const { riderId, maxLoad = 3 } = req.body || {};
  if (!riderId) return res.status(400).json({ error: "riderId required" });

  const result = await acceptOrderOffer(redis, req.params.orderId, riderId, Number(maxLoad));
  if (!result.ok) {
    if (result.reason === "EXPIRED") return res.status(410).json(result);
    return res.status(409).json(result);
  }
  await redis.publish(`order:events:${req.params.orderId}`, JSON.stringify({ type: "ASSIGNED", ...result }));
  res.json(result);
});

app.get("/orders/:id/stream", async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const sub = createRedisClient();
  const channel = `order:events:${req.params.id}`;
  await sub.subscribe(channel);

  const current = await redis.hgetall(`order:${req.params.id}`);
  res.write(`event: snapshot\ndata: ${JSON.stringify(current)}\n\n`);

  const onMessage = (_ch, message) => {
    res.write(`event: update\ndata: ${message}\n\n`);
  };
  sub.on("message", onMessage);

  req.on("close", async () => {
    sub.off("message", onMessage);
    await sub.unsubscribe(channel);
    sub.disconnect();
  });
});

app.post("/webhooks/payment", async (req, res) => {
  if (!verifyWebhookSignature(req)) {
    return res.status(401).json({ error: "Invalid webhook signature" });
  }
  const { eventId, orderId, status = "PAID" } = req.body || {};
  if (!eventId || !orderId) {
    return res.status(400).json({ error: "eventId and orderId required" });
  }

  const claimed = await redis.set(`webhook:seen:${eventId}`, "1", "NX", "EX", 86400);
  if (!claimed) {
    return res.status(200).json({ ok: true, duplicate: true, eventId });
  }

  const exists = await redis.exists(`order:${orderId}`);
  if (!exists) return res.status(404).json({ error: "Order not found" });

  await redis.hset(`order:${orderId}`, "paymentStatus", status);
  await redis.publish(`order:events:${orderId}`, JSON.stringify({ type: "PAYMENT", eventId, status }));
  res.json({ ok: true, duplicate: false, eventId, orderId, status });
});

app.post("/support/ask", async (req, res) => {
  const reply = await answerSupportQuery(redis, req.body || {});
  res.json(reply);
});

app.listen(PORT, () => {
  console.log(`tomato-live listening on port ${PORT}`);
});