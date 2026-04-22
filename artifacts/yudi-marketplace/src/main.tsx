import { createRoot } from "react-dom/client";
import { setBaseUrl } from "@workspace/api-client-react/custom-fetch";
import App from "./App";
import "./index.css";

const apiBaseRaw = import.meta.env.VITE_API_BASE_URL?.trim();
if (import.meta.env.PROD && !apiBaseRaw) {
  throw new Error(
    "VITE_API_BASE_URL is required in production (set it in Vercel env and redeploy).",
  );
}
if (apiBaseRaw) {
  const normalizedBase = apiBaseRaw.replace(/\/+$/, "");
  if (/\/api$/i.test(normalizedBase)) {
    throw new Error("VITE_API_BASE_URL must be API origin only, without /api suffix.");
  }
  setBaseUrl(normalizedBase);
}

createRoot(document.getElementById("root")!).render(<App />);
