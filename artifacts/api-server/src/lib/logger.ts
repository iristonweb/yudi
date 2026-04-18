import pino, { type Logger } from "pino";
import { isVercelRuntime } from "../runtime.js";

const isProduction = process.env.NODE_ENV === "production";
const isVercel = isVercelRuntime();

function vercelLogger(): Logger {
  const log =
    (level: "log" | "error" | "warn") =>
    (obj: unknown, msg?: string) => {
      if (typeof msg === "string") {
        console[level](msg, obj);
      } else {
        console[level](obj);
      }
    };
  return {
    info: log("log"),
    error: log("error"),
    warn: log("warn"),
  } as unknown as Logger;
}

export const logger: Logger = isVercel
  ? vercelLogger()
  : pino({
      level: process.env.LOG_LEVEL ?? "info",
      redact: [
        "req.headers.authorization",
        "req.headers.cookie",
        "res.headers['set-cookie']",
      ],
      ...(isProduction
        ? {}
        : {
            transport: {
              target: "pino-pretty",
              options: { colorize: true },
            },
          }),
    });
