import { ACCEPT_OFFER_LUA } from "./core.js";

export async function pingRiderLocation(redis, riderId, lon, lat) {
  await redis.geoadd("riders:geo", lon, lat, riderId);
  await redis.set(`rider:${riderId}:last_seen`, Date.now().toString(), "EX", 300);
}

export async function createOrderAndQueue(redis, orderId, payload) {
  const key = `order:${orderId}`;
  await redis.hset(key, {
    id: orderId,
    status: "CREATED",
    lon: String(payload.lon),
    lat: String(payload.lat),
    amount: String(payload.amount ?? 0),
    riderId: ""
  });
  await redis.zadd("orders:queue", Date.now(), orderId);
  return redis.hgetall(key);
}

export async function offerOrderToNearestRider(redis, orderId, ttlSeconds = 20) {
  const order = await redis.hgetall(`order:${orderId}`);
  if (!order || !order.lon || !order.lat) return null;

  const candidates = await redis.georadius(
    "riders:geo",
    Number(order.lon),
    Number(order.lat),
    10,
    "km",
    "ASC",
    "COUNT",
    5
  );
  if (!candidates.length) return null;

  const riderId = candidates[0];
  const offerKey = `offer:${orderId}`;
  await redis.hset(offerKey, {
    orderId,
    riderId,
    expiresAt: String(Date.now() + ttlSeconds * 1000)
  });
  await redis.expire(offerKey, ttlSeconds);
  return { orderId, riderId, ttlSeconds };
}

export async function acceptOrderOffer(redis, orderId, riderId, maxLoad = 3) {
  const res = await redis.eval(
    ACCEPT_OFFER_LUA,
    3,
    `offer:${orderId}`,
    `order:${orderId}`,
    `rider:${riderId}:load`,
    riderId,
    String(maxLoad)
  );
  const [ok, reason] = res;
  if (Number(ok) === 1) {
    await redis.zrem("orders:queue", orderId);
    return { ok: true, status: "ASSIGNED", riderId };
  }
  return { ok: false, reason };
}