import { type Request, type Response, type NextFunction } from "express";
import { AppError } from "./errors.js";
import { logger } from "../lib/logger.js";

export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }

  logger.error({ err, url: req.url, method: req.method }, "Unhandled error");

  res.status(500).json({
    error: "Internal server error",
    code: "INTERNAL_ERROR",
  });
}
