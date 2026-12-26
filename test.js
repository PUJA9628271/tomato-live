import crypto from "node:crypto";

const BASE_URL = (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || "whsec_aiopen_r2_test";

function assert(cond, msg) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

async function req(path, opts = {}) {
  const res = await fetch(`${BASE_URL}${path}`, opts);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}

async function run() {
  // 1. Health & Docs
  const health = await req("/health");
  assert(health.status === 200 && health.json?.ok, "GET /health should be ok");

  const docs = await req("/docs");
  assert(docs.status === 200 && Array.isArray(docs.json?.endpoints), "GET /docs should list endpoints");

  // 2. Rider Ping (GEOADD)
  const riderId = `rider-${Date.now()}`;
  const ping = await req("/riders/ping", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ riderId, lon: 77.03, lat: 28.61 })
  });
  assert(ping.status === 200, "POST /riders/ping should return 200");

  // 3. Idempotent Order Creation
  const idemKey = `idem-${Date.now()}`;
  const orderBody = JSON.stringify({ lon: 77.03, lat: 28.61, amount: 250 });
  const o1 = await req("/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": idemKey },
    body: orderBody
  });
  const o2 = await req("/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": idemKey },
    body: orderBody
  });
  assert(o1.status === 201 && o2.status === 200 && o1.json.id === o2.json.id, "Idempotent order creation failed");
  const orderId = o1.json.id;

  // 4. Dispatch Offer & Atomic Accept
  const offer = await req(`/dispatch/${orderId}/offer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ttlSeconds: 20 })
  });
  assert(offer.status === 200 && offer.json?.riderId, "POST /dispatch/:orderId/offer failed");

  const accept = await req(`/dispatch/${orderId}/accept`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ riderId: offer.json.riderId })
  });
  assert(accept.status === 200 && accept.json?.status === "ASSIGNED", "Accept offer failed");

  // 5. Duplicate Accept -> 409 or 410
  const acceptAgain = await req(`/dispatch/${orderId}/accept`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ riderId: offer.json.riderId })
  });
  assert(acceptAgain.status === 409 || acceptAgain.status === 410, "Duplicate accept should return 409/410");

  // 6. Signed Payment Webhook (Idempotent)
  const eventId = `evt-${Date.now()}`;
  const whBody = JSON.stringify({ eventId, orderId, status: "PAID" });
  const sig = crypto.createHmac("sha256", WEBHOOK_SECRET).update(whBody).digest("hex");

  const wh1 = await req("/webhooks/payment", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-webhook-signature": sig },
    body: whBody
  });
  const wh2 = await req("/webhooks/payment", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-webhook-signature": sig },
    body: whBody
  });
  assert(wh1.status === 200 && wh1.json?.duplicate === false, "First webhook failed");
  assert(wh2.status === 200 && wh2.json?.duplicate === true, "Duplicate webhook check failed");

  // 7. Support Query
  const sup = await req("/support/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ orderId, question: "Where is my rider?" })
  });
  assert(sup.status === 200 && sup.json?.answer, "POST /support/ask failed");

  console.log("ALL PASSED");
}

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});