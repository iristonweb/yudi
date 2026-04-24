import { createHmac, timingSafeEqual } from "crypto";

export interface JwtPayload {
  sub: string;
  userId: number;
  steamId: string;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}

function base64UrlEncode(data: string): string {
  return Buffer.from(data)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

function base64UrlDecode(data: string): string {
  const padding = "=".repeat((4 - (data.length % 4)) % 4);
  return Buffer.from(
    data.replace(/-/g, "+").replace(/_/g, "/") + padding,
    "base64",
  ).toString();
}

const EXPIRES_IN = 7 * 24 * 60 * 60; // 7 days in seconds
const DEFAULT_JWT_ISSUER = "n4r-api";
const DEFAULT_JWT_AUDIENCE = "n4r-web";

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret) {
    throw new Error("SESSION_SECRET is not configured");
  }
  if (process.env.NODE_ENV === "production" && secret.length < 32) {
    throw new Error("SESSION_SECRET must be at least 32 characters in production");
  }
  return secret;
}

function getJwtIssuer(): string {
  return process.env.JWT_ISSUER?.trim() || DEFAULT_JWT_ISSUER;
}

function getJwtAudience(): string {
  return process.env.JWT_AUDIENCE?.trim() || DEFAULT_JWT_AUDIENCE;
}

export function signToken(payload: Omit<JwtPayload, "iat" | "exp" | "iss" | "aud">): string {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: JwtPayload = {
    ...payload,
    iss: getJwtIssuer(),
    aud: getJwtAudience(),
    iat: now,
    exp: now + EXPIRES_IN,
  };

  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64UrlEncode(JSON.stringify(fullPayload));
  const signingInput = `${header}.${body}`;
  const secret = getSessionSecret();

  const signature = createHmac("sha256", secret)
    .update(signingInput)
    .digest("base64url");

  return `${signingInput}.${signature}`;
}

export function verifyToken(token: string): JwtPayload {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid token format");
  }

  const [header, body, signature] = parts;
  const signingInput = `${header}.${body}`;
  const secret = getSessionSecret();
  const expectedSig = createHmac("sha256", secret)
    .update(signingInput)
    .digest("base64url");

  const sigBuffer = Buffer.from(signature, "base64url");
  const expectedBuffer = Buffer.from(expectedSig, "base64url");

  if (
    sigBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(sigBuffer, expectedBuffer)
  ) {
    throw new Error("Invalid token signature");
  }

  const payload = JSON.parse(base64UrlDecode(body)) as JwtPayload;
  const now = Math.floor(Date.now() / 1000);

  if (!payload || typeof payload !== "object") {
    throw new Error("Invalid token payload");
  }
  if (
    typeof payload.sub !== "string" ||
    !Number.isInteger(payload.userId) ||
    typeof payload.steamId !== "string" ||
    typeof payload.iat !== "number" ||
    typeof payload.exp !== "number" ||
    typeof payload.iss !== "string" ||
    typeof payload.aud !== "string"
  ) {
    throw new Error("Malformed token payload");
  }
  if (payload.exp < now) {
    throw new Error("Token expired");
  }
  if (payload.iss !== getJwtIssuer()) {
    throw new Error("Invalid token issuer");
  }
  if (payload.aud !== getJwtAudience()) {
    throw new Error("Invalid token audience");
  }

  return payload;
}
