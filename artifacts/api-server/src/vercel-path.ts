import type { Request, Response, NextFunction } from "express";

/**
 * On Vercel, the URL seen by Express may be `/healthz` (prefix stripped) or
 * `/api/healthz` (full path). We mount the API router at `/` when VERCEL is set,
 * so strip a leading `/api` when present to match routes defined as `/healthz`, `/v1/...`.
 */
export function stripApiPrefixForVercel(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const raw = req.url ?? "/";
  const q = raw.indexOf("?");
  const pathOnly = q === -1 ? raw : raw.slice(0, q);
  const search = q === -1 ? "" : raw.slice(q);

  if (pathOnly === "/api" || pathOnly.startsWith("/api/")) {
    const rest = pathOnly === "/api" ? "/" : pathOnly.slice(4) || "/";
    req.url = rest + search;
  }

  next();
}
