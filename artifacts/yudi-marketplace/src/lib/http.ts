const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
const SESSION_COOKIE_NAME = import.meta.env.VITE_SESSION_COOKIE_NAME ?? "yudi_session";
const CSRF_HEADER_NAME = "X-CSRF-Token";

function resolveCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const entries = document.cookie
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);
  const direct = entries.find((entry) =>
    entry.startsWith(`${SESSION_COOKIE_NAME}_csrf=`),
  );
  if (direct) {
    return decodeURIComponent(direct.split("=", 2)[1] ?? "");
  }
  const fallback = entries.find((entry) => entry.split("=", 1)[0]?.endsWith("_csrf"));
  if (!fallback) return null;
  return decodeURIComponent(fallback.split("=", 2)[1] ?? "");
}

function isMutatingMethod(method: string | undefined): boolean {
  const normalized = (method ?? "GET").toUpperCase();
  return normalized === "POST" || normalized === "PUT" || normalized === "PATCH" || normalized === "DELETE";
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${API_BASE_URL}/api${path}`;
  const headers = {
    "Content-Type": "application/json",
    ...(init?.headers ?? {}),
  } as Record<string, string>;
  if (isMutatingMethod(init?.method) && !headers[CSRF_HEADER_NAME]) {
    const token = resolveCsrfToken();
    if (token) {
      headers[CSRF_HEADER_NAME] = token;
    }
  }
  const res = await fetch(url, {
    ...init,
    credentials: "include",
    headers,
  });
  if (!res.ok) {
    const payload = await res.text();
    throw new Error(payload || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}
