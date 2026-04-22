import {
  type Request,
  type Response as ExpressResponse,
  type NextFunction,
} from "express";
import { logger } from "../lib/logger.js";

interface RateLimitOptions {
  windowMs: number;
  max: number;
}

interface KvHttpResponse {
  ok: boolean;
  status: number;
  json(): Promise<Array<{ result?: unknown }>>;
}

const store = new Map<string, { count: number; resetAt: number }>();
const kvApiUrl = process.env.KV_REST_API_URL?.trim();
const kvApiToken = process.env.KV_REST_API_TOKEN?.trim();
const hasDistributedKv = Boolean(kvApiUrl && kvApiToken);
let productionKvWarningLogged = false;

export function createRateLimit(options: RateLimitOptions) {
  const { windowMs, max } = options;

  return function rateLimit(
    req: Request,
    res: ExpressResponse,
    next: NextFunction,
  ): void {
    if (
      !hasDistributedKv &&
      process.env.NODE_ENV === "production" &&
      !productionKvWarningLogged
    ) {
      productionKvWarningLogged = true;
      logger.warn(
        "KV_REST_API_URL/KV_REST_API_TOKEN not configured; using in-memory rate limiting in production",
      );
    }

    const key =
      req.ip ?? req.headers["x-forwarded-for"]?.toString() ?? "unknown";
    void (async () => {
      const result = hasDistributedKv
        ? await consumeDistributedLimit(key, options)
        : consumeInMemoryLimit(key, options);

      if (!result.allowed) {
        res.status(429).json({
          error: "Too many requests",
          code: "RATE_LIMITED",
          retryAfter: result.retryAfterSeconds,
        });
        return;
      }
      next();
    })().catch((err) => {
      logger.warn({ err }, "Rate limiter failed; fallback to memory store");
      const result = consumeInMemoryLimit(key, options);
      if (!result.allowed) {
        res.status(429).json({
          error: "Too many requests",
          code: "RATE_LIMITED",
          retryAfter: result.retryAfterSeconds,
        });
        return;
      }
      next();
    });
  };
}

function consumeInMemoryLimit(
  key: string,
  options: RateLimitOptions,
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const entry = store.get(key);

  if (!entry || now > entry.resetAt) {
    store.set(key, { count: 1, resetAt: now + options.windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  entry.count += 1;
  if (entry.count > options.max) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

async function consumeDistributedLimit(
  key: string,
  options: RateLimitOptions,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const scopedKey = `ratelimit:${options.windowMs}:${options.max}:${key}`;
  const kvResponse = (await fetch(`${kvApiUrl}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${kvApiToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify([
      ["INCR", scopedKey],
      ["PEXPIRE", scopedKey, `${options.windowMs}`, "NX"],
      ["PTTL", scopedKey],
    ]),
  })) as unknown as KvHttpResponse;

  if (!kvResponse.ok) {
    throw new Error(`KV pipeline failed: ${kvResponse.status}`);
  }

  const payload = await kvResponse.json();
  const count = Number(payload[0]?.result ?? 0);
  const pttlMs = Number(payload[2]?.result ?? options.windowMs);

  if (!Number.isFinite(count) || count <= options.max) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  const retryAfterMs = Number.isFinite(pttlMs) && pttlMs > 0 ? pttlMs : options.windowMs;
  return {
    allowed: false,
    retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
  };
}

export const defaultRateLimit = createRateLimit({
  windowMs: 60_000,
  max: 100,
});

export const strictRateLimit = createRateLimit({
  windowMs: 60_000,
  max: 20,
});
