import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import { yudiPwaIcons } from "./scripts/pwa-icons";

/** Default dev/preview port — avoid 5173 (often used by other local Vite apps). */
const DEFAULT_PORT = "5174";

const rawPort = process.env.PORT ?? DEFAULT_PORT;

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH ?? "/";
const apiProxyTarget = process.env.API_PROXY_TARGET ?? process.env.VITE_API_BASE_URL;

export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    // PWA icons are generated at build time (public/icons/) — the repository
    // intentionally carries no binary icon assets.
    yudiPwaIcons(path.resolve(import.meta.dirname, "public", "icons")),
  ],
  resolve: {
    conditions: ["workspace", "import", "module", "browser", "default"],
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    port,
    host: "0.0.0.0",
    ...(apiProxyTarget
      ? {
          proxy: {
            "/api": {
              target: apiProxyTarget,
              changeOrigin: true,
            },
          },
        }
      : {}),
    allowedHosts: true,
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
