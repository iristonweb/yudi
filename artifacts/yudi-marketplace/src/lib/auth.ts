import { useEffect } from "react";
import { setAuthTokenGetter } from "@workspace/api-client-react";

export function initAuth() {
  setAuthTokenGetter(() => {
    return localStorage.getItem("yudi_token");
  });
}

export function setToken(token: string) {
  localStorage.setItem("yudi_token", token);
}

export function clearToken() {
  localStorage.removeItem("yudi_token");
}

export function useAuthInit() {
  useEffect(() => {
    initAuth();
  }, []);
}
