/**
 * CommonJS config so `drizzle-kit push` works on Windows (avoids ESM "require is not defined"
 * when loading drizzle.config.ts). Loads repo-root .env like the previous TS config.
 */
const fs = require("node:fs");
const path = require("node:path");
const { config } = require("dotenv");
const { defineConfig } = require("drizzle-kit");

const repoRoot = path.join(__dirname, "../..");
const hasExplicitDatabaseUrl = Boolean(process.env.DATABASE_URL?.trim());
config({ path: path.join(repoRoot, ".env") });

/** Optional: same DATABASE_URL as Vercel Production — overrides .env so `pnpm db:push` targets cloud DB. */
const vercelEnv = path.join(repoRoot, ".env.vercel");
if (fs.existsSync(vercelEnv)) {
  config({ path: vercelEnv, override: !hasExplicitDatabaseUrl });
}

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL missing: set in .env or create .env.vercel (see .env.example)",
  );
}

module.exports = defineConfig({
  // Use compiled JS so drizzle-kit (CJS) resolves ESM ./users.js imports; run `tsc -b` before push.
  schema: "./dist/schema/index.js",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
});
