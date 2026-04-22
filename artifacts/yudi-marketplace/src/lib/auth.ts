import { useEffect } from "react";
import { setAuthTokenGetter } from "@workspace/api-client-react";

const YUDI_TOKEN_KEY = "yudi_token";

export function hasStoredAuthToken(): boolean {
  // Cookie-based sessions are opaque to JS (HttpOnly), so we can't inspect directly.
  // Keep queries enabled and let /auth/me decide auth state.
  return true;
}

export function initAuth() {
  setAuthTokenGetter(null);
}

export function clearToken() {
  // Legacy cleanup: remove old token if user had previous localStorage-based sessions.
  localStorage.removeItem(YUDI_TOKEN_KEY);
}

export function useAuthInit() {
  useEffect(() => {
    initAuth();
  }, []);
}
