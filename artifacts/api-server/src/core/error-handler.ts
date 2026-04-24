import { type Request, type Response, type NextFunction } from "express";
import { AppError } from "./errors.js";
import { logger } from "../lib/logger.js";
import { mapKnownDbError } from "./db-error-mapper.js";

export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const normalized = err instanceof AppError ? err : mapKnownDbError(err);
  if (normalized) {
    res.status(normalized.statusCode).json({
      error: normalized.message,
      code: normalized.code,
      ...(normalized.details ? { details: normalized.details } : {}),
    });
    return;
  }

  const cause =
    err &&
    typeof err === "object" &&
    "cause" in err &&
    (err as Error & { cause?: unknown }).cause;
  const causePayload =
    cause instanceof Error
      ? {
          message: cause.message,
          name: cause.name,
          ...("code" in cause &&
          typeof (cause as NodeJS.ErrnoException).code === "string"
            ? { code: (cause as NodeJS.ErrnoException).code }
            : {}),
        }
      : cause;
  logger.error(
    { err, cause: causePayload, url: req.url, method: req.method },
    "Unhandled error",
  );

  res.status(500).json({
    error: "Internal server error",
    code: "INTERNAL_ERROR",
  });
}
