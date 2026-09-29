import Redis from "ioredis";
import { ConflictError } from "@learning/shared";

const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379");

export async function assertApiKeyRateLimit(prefix: string, limit = 120, windowSeconds = 60) {
  const key = `rate:api-key:${prefix}:${Math.floor(Date.now() / 1000 / windowSeconds)}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, windowSeconds);
  if (count > limit) throw new ConflictError("API key rate limit exceeded", { limit, windowSeconds });
}
