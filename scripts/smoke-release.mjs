#!/usr/bin/env node

const apiBase = process.env.SMOKE_API_BASE_URL?.trim();
if (!apiBase) {
  throw new Error("SMOKE_API_BASE_URL is required");
}

const base = apiBase.replace(/\/+$/, "");

async function readJsonOrText(response) {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return response.json();
  }
  return response.text();
}

async function assertEndpoint(name, path, validate) {
  const url = `${base}${path}`;
  const response = await fetch(url, {
    headers: { accept: "application/json" },
  });
  const body = await readJsonOrText(response);
  if (!response.ok) {
    throw new Error(`${name} failed: ${response.status} ${JSON.stringify(body)}`);
  }
  validate(body);
  console.log(`✓ ${name}`);
}

await assertEndpoint("API health", "/api/healthz", (body) => {
  if (!body || body.status !== "ok") {
    throw new Error("health payload mismatch");
  }
});

await assertEndpoint("API readiness", "/api/readyz", (body) => {
  if (!body || body.status !== "ready") {
    throw new Error("ready payload mismatch");
  }
});

await assertEndpoint("Marketplace items", "/api/v1/items?limit=1", (body) => {
  if (!body || !Array.isArray(body.items) || typeof body.total !== "number") {
    throw new Error("items payload mismatch");
  }
});

await assertEndpoint("Steam auth URL", "/api/v1/auth/steam/url", (body) => {
  if (!body || typeof body.url !== "string") {
    throw new Error("steam url payload mismatch");
  }
  if (!body.url.startsWith("https://steamcommunity.com/openid/login")) {
    throw new Error("steam url host mismatch");
  }
});

console.log("Release smoke checks passed.");
