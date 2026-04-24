import { afterEach, describe, expect, it } from "vitest";
import { validateCriticalEnv } from "./validate-env.js";

const envBackup = { ...process.env };

function resetEnv() {
  process.env = { ...envBackup };
}

describe("validateCriticalEnv", () => {
  afterEach(() => {
    resetEnv();
  });

  it("does not throw outside strict/prod mode", () => {
    process.env.NODE_ENV = "development";
    delete process.env.STRICT_ENV_VALIDATION;
    delete process.env.SESSION_SECRET;
    delete process.env.FRONTEND_URL;
    delete process.env.DATABASE_URL;

    expect(() => validateCriticalEnv()).not.toThrow();
  });

  it("throws when mandatory values are missing in production", () => {
    process.env.NODE_ENV = "production";
    delete process.env.SESSION_SECRET;
    delete process.env.FRONTEND_URL;
    delete process.env.DATABASE_URL;

    expect(() => validateCriticalEnv()).toThrow(/SESSION_SECRET is required/);
  });

  it("warns for localhost DATABASE_URL in production", () => {
    process.env.NODE_ENV = "production";
    process.env.SESSION_SECRET = "a".repeat(40);
    process.env.FRONTEND_URL = "https://market.example.com";
    process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/yudi";
    process.env.ADMIN_USER_IDS = "1";
    process.env.KV_REST_API_URL = "https://kv.example.com";
    process.env.KV_REST_API_TOKEN = "token";

    expect(() => validateCriticalEnv()).not.toThrow();
  });

  it("passes with required production env vars and external database", () => {
    process.env.NODE_ENV = "production";
    process.env.SESSION_SECRET = "a".repeat(40);
    process.env.FRONTEND_URL = "https://market.example.com";
    process.env.DATABASE_URL =
      "postgresql://postgres:postgres@db.example.com:5432/yudi?sslmode=require";
    process.env.ADMIN_USER_IDS = "1";
    process.env.KV_REST_API_URL = "https://kv.example.com";
    process.env.KV_REST_API_TOKEN = "token";

    expect(() => validateCriticalEnv()).not.toThrow();
  });

  it("throws when KV settings are missing in production", () => {
    process.env.NODE_ENV = "production";
    process.env.SESSION_SECRET = "a".repeat(40);
    process.env.FRONTEND_URL = "https://market.example.com";
    process.env.DATABASE_URL =
      "postgresql://postgres:postgres@db.example.com:5432/yudi?sslmode=require";
    process.env.ADMIN_USER_IDS = "1";
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;

    expect(() => validateCriticalEnv()).toThrow(/KV_REST_API_URL and KV_REST_API_TOKEN/);
  });

  it("allows emergency in-memory rate limit fallback", () => {
    process.env.NODE_ENV = "production";
    process.env.SESSION_SECRET = "a".repeat(40);
    process.env.FRONTEND_URL = "https://market.example.com";
    process.env.DATABASE_URL =
      "postgresql://postgres:postgres@db.example.com:5432/yudi?sslmode=require";
    process.env.ADMIN_USER_IDS = "1";
    process.env.ALLOW_IN_MEMORY_RATE_LIMIT = "true";
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;

    expect(() => validateCriticalEnv()).not.toThrow();
  });
});
