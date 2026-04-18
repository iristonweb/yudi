/**
 * CommonJS config so `drizzle-kit push` works on Windows (avoids ESM "require is not defined"
 * when loading drizzle.config.ts). Loads repo-root .env like the previous TS config.
 */
const path = require("node:path");
const { config } = require("dotenv");
const { defineConfig } = require("drizzle-kit");

config({ path: path.join(__dirname, "../../.env") });

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL, ensure the database is provisioned");
}

module.exports = defineConfig({
  // Use compiled JS so drizzle-kit (CJS) resolves ESM ./users.js imports; run `tsc -b` before push.
  schema: "./dist/schema/index.js",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
});
