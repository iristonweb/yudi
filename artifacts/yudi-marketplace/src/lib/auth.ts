import { useEffect } from "react";
import { setAuthTokenGetter } from "@workspace/api-client-react";

const YUDI_TOKEN_KEY = "yudi_token";

export function hasStoredAuthToken(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(localStorage.getItem(YUDI_TOKEN_KEY));
}

export function initAuth() {
  setAuthTokenGetter(() => {
    return localStorage.getItem(YUDI_TOKEN_KEY);
  });
}

export function setToken(token: string) {
  localStorage.setItem(YUDI_TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(YUDI_TOKEN_KEY);
}

export function useAuthInit() {
  useEffect(() => {
    initAuth();
  }, []);
}
