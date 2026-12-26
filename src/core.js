import Redis from "ioredis";

export function createRedisClient() {
  const url = process.env.REDIS_URL || "redis://localhost:6379";
  return new Redis(url, { maxRetriesPerRequest: 3 });
}

export const ACCEPT_OFFER_LUA = `
local offerKey = KEYS[1]
local orderKey = KEYS[2]
local riderLoadKey = KEYS[3]
local riderId = ARGV[1]
local maxLoad = tonumber(ARGV[2])

if redis.call("EXISTS", offerKey) == 0 then
  return {0, "EXPIRED"}
end

local currentOfferRider = redis.call("HGET", offerKey, "riderId")
if currentOfferRider ~= riderId then
  return {0, "NOT_CURRENT_OFFER"}
end

local status = redis.call("HGET", orderKey, "status")
if status == "ASSIGNED" or status == "DELIVERED" then
  return {0, "ALREADY_ASSIGNED"}
end

local load = tonumber(redis.call("GET", riderLoadKey) or "0")
if load >= maxLoad then
  return {0, "CAPACITY_FULL"}
end

redis.call("INCR", riderLoadKey)
redis.call("HSET", orderKey, "status", "ASSIGNED", "riderId", riderId)
redis.call("DEL", offerKey)
return {1, "ASSIGNED"}
`;