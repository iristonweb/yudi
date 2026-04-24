const DEFAULT_COOKIE_NAME = "yudi_session";
const DEFAULT_CSRF_COOKIE_SUFFIX = "_csrf";
const DEFAULT_CSRF_HEADER_NAME = "x-csrf-token";
const DEFAULT_COOKIE_TTL_SECONDS = 7 * 24 * 60 * 60;

function parseBoolean(value: string | undefined): boolean | undefined {
  if (!value) return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  return undefined;
}

export function getSessionCookieName(): string {
  const raw = process.env.SESSION_COOKIE_NAME?.trim();
  return raw && raw.length > 0 ? raw : DEFAULT_COOKIE_NAME;
}

export function getSessionCsrfCookieName(): string {
  return `${getSessionCookieName()}${DEFAULT_CSRF_COOKIE_SUFFIX}`;
}

export function getSessionCsrfHeaderName(): string {
  return DEFAULT_CSRF_HEADER_NAME;
}

export function getSessionTtlSeconds(): number {
  const raw = process.env.SESSION_TTL_SECONDS?.trim();
  if (!raw) return DEFAULT_COOKIE_TTL_SECONDS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_COOKIE_TTL_SECONDS;
  }
  return Math.floor(parsed);
}

export function shouldUseSecureCookies(): boolean {
  const explicit = parseBoolean(process.env.SESSION_COOKIE_SECURE);
  if (explicit !== undefined) return explicit;
  return process.env.NODE_ENV === "production";
}

export function getSessionCookieDomain(): string | undefined {
  const raw = process.env.SESSION_COOKIE_DOMAIN?.trim();
  return raw && raw.length > 0 ? raw : undefined;
}

export function getSessionSameSite(): "lax" | "strict" | "none" {
  const raw = process.env.SESSION_COOKIE_SAMESITE?.trim().toLowerCase();
  if (raw === "strict" || raw === "none") return raw;
  return process.env.NODE_ENV === "production" ? "none" : "lax";
}
