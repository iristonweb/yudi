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

  it("rejects localhost DATABASE_URL in production", () => {
    process.env.NODE_ENV = "production";
    process.env.SESSION_SECRET = "a".repeat(40);
    process.env.FRONTEND_URL = "https://market.example.com";
    process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/yudi";

    expect(() => validateCriticalEnv()).toThrow(/managed external Postgres/);
  });

  it("passes with required production env vars and external database", () => {
    process.env.NODE_ENV = "production";
    process.env.SESSION_SECRET = "a".repeat(40);
    process.env.FRONTEND_URL = "https://market.example.com";
    process.env.DATABASE_URL =
      "postgresql://postgres:postgres@db.example.com:5432/yudi?sslmode=require";

    expect(() => validateCriticalEnv()).not.toThrow();
  });
});
