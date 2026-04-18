import type { Request } from "express";

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  if (value === undefined) return undefined;
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return undefined;
  const token = raw.split(",")[0]?.trim();
  return token || undefined;
}

/**
 * Public URL scheme and host as seen by the client (behind reverse proxies).
 * Normalizes comma-separated x-forwarded-proto and array-shaped headers.
 */
export function getPublicRequestOrigin(req: Request): { protocol: string; host: string } {
  const protoHeader =
    firstHeaderValue(req.headers["x-forwarded-proto"] as string | string[] | undefined) ??
    firstHeaderValue(req.get("x-forwarded-proto") ?? undefined);
  const protocol = (protoHeader ?? req.protocol).replace(/:$/, "");

  /** Vercel / many CDNs set this when Host is internal or the deployment hostname. */
  const forwardedHost =
    firstHeaderValue(req.headers["x-forwarded-host"] as string | string[] | undefined) ??
    firstHeaderValue(req.get("x-forwarded-host") ?? undefined);
  const hostHeader =
    forwardedHost ??
    firstHeaderValue(req.headers.host as string | string[] | undefined) ??
    firstHeaderValue(req.get("host") ?? undefined);
  const host = hostHeader ?? "localhost";

  return { protocol, host };
}
