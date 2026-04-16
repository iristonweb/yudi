import { type Request, type Response, type NextFunction } from "express";

interface RateLimitOptions {
  windowMs: number;
  max: number;
}

const store = new Map<string, { count: number; resetAt: number }>();

export function createRateLimit(options: RateLimitOptions) {
  const { windowMs, max } = options;

  return function rateLimit(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    const key =
      req.ip ?? req.headers["x-forwarded-for"]?.toString() ?? "unknown";
    const now = Date.now();
    const entry = store.get(key);

    if (!entry || now > entry.resetAt) {
      store.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    entry.count += 1;

    if (entry.count > max) {
      res.status(429).json({
        error: "Too many requests",
        code: "RATE_LIMITED",
        retryAfter: Math.ceil((entry.resetAt - now) / 1000),
      });
      return;
    }

    next();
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
