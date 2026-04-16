import { useEffect } from "react";
import { setAuthTokenGetter } from "@workspace/api-client-react";

export function initAuth() {
  setAuthTokenGetter(() => {
    return localStorage.getItem("n4r_token");
  });
}

export function setToken(token: string) {
  localStorage.setItem("n4r_token", token);
}

export function clearToken() {
  localStorage.removeItem("n4r_token");
}

export function useAuthInit() {
  useEffect(() => {
    initAuth();
  }, []);
}
