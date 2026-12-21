#!/usr/bin/env node

const apiBase = process.env.SMOKE_API_BASE_URL?.trim();
if (!apiBase) {
  throw new Error("SMOKE_API_BASE_URL is required");
}

const base = apiBase.replace(/\/+$/, "");
const authToken = process.env.SMOKE_AUTH_TOKEN?.trim();

async function readJsonOrText(response) {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return response.json();
  }
  return response.text();
}

async function request(path, init = {}) {
  const headers = {
    accept: "application/json",
    ...(init.headers ?? {}),
  };
  if (authToken) {
    headers.authorization = `Bearer ${authToken}`;
  }
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers,
  });
  const body = await readJsonOrText(response);
  return { response, body };
}

function assertOk(name, response, body) {
  if (!response.ok) {
    throw new Error(`${name} failed: ${response.status} ${JSON.stringify(body)}`);
  }
  console.log(`✓ ${name}`);
}

const health = await request("/api/healthz");
assertOk("API health", health.response, health.body);

const ready = await request("/api/readyz");
assertOk("API readiness", ready.response, ready.body);

const listings = await request("/api/v1/items?limit=5");
assertOk("Marketplace listings", listings.response, listings.body);
if (!Array.isArray(listings.body?.items)) {
  throw new Error("Expected items array in marketplace payload");
}

if (!authToken) {
  console.log(
    "INFO: SMOKE_AUTH_TOKEN is not set. Authenticated MVP flow steps were skipped.",
  );
  process.exit(0);
}

const me = await request("/api/v1/auth/me");
assertOk("Auth me", me.response, me.body);

const depositIntent = await request("/api/v1/wallet/deposit/intent", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    amount: 25,
    method: "card",
  }),
});
if (depositIntent.response.status === 403) {
  throw new Error(
    "Deposit intent rejected (403): simulated deposit rails are disabled on this environment. " +
      "Set ENABLE_MOCK_DEPOSITS=true (staging only) to run the MVP smoke flow against it.",
  );
}
assertOk("Create deposit intent", depositIntent.response, depositIntent.body);
if (!depositIntent.body?.intentId) {
  throw new Error("Deposit intent did not return intentId");
}

const depositConfirm = await request("/api/v1/wallet/deposit/confirm", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    intentId: depositIntent.body.intentId,
    providerReference: `smoke-${Date.now()}`,
  }),
});
assertOk("Confirm deposit", depositConfirm.response, depositConfirm.body);

const tradableItem = listings.body.items.find((item) => item.ownerId !== me.body.id);
if (!tradableItem) {
  throw new Error("No tradable item found for current user");
}

// The item belongs to another user, so the P2P lane is the valid choice
// (BOT lane is reserved for the platform liquidity pool — Iteration B).
const createTrade = await request("/api/v1/trading/trades", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    itemId: tradableItem.id,
    tradeType: "p2p",
    idempotencyKey: `smoke-${Date.now()}`,
  }),
});
assertOk("Create trade", createTrade.response, createTrade.body);

const tradeId = createTrade.body?.id;
if (!tradeId) {
  throw new Error("Trade creation did not return id");
}

// The confirm endpoint now only accepts trades that reached "offer_sent".
// Execution workers must advance the trade (ENABLE_BACKGROUND_WORKERS=true,
// or an admin triggers POST /admin/executor/run) — this poll makes the
// pipeline explicit instead of relying on the old "confirm from pending" hole.
const deadline = Date.now() + 20_000;
let tradeStatus = null;
while (Date.now() < deadline) {
  const trade = await request(`/api/v1/trading/trades/${tradeId}`);
  assertOk(`Poll trade ${tradeId}`, trade.response, trade.body);
  tradeStatus = trade.body?.status;
  if (tradeStatus === "offer_sent" || tradeStatus === "completed") break;
  await new Promise((resolve) => setTimeout(resolve, 1_000));
}
if (tradeStatus !== "offer_sent" && tradeStatus !== "completed") {
  throw new Error(
    `Trade ${tradeId} did not reach "offer_sent" within 20s (current: "${tradeStatus}"). ` +
      "Start execution workers (ENABLE_BACKGROUND_WORKERS=true) or trigger POST /api/v1/admin/executor/run before confirming.",
  );
}

const confirmTrade = await request(`/api/v1/trading/trades/${tradeId}/confirm`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({}),
});
assertOk("Confirm trade", confirmTrade.response, confirmTrade.body);

const ledger = await request("/api/v1/wallet/ledger?limit=10");
assertOk("Wallet ledger", ledger.response, ledger.body);

const notifications = await request("/api/v1/notifications?limit=10");
assertOk("Notifications", notifications.response, notifications.body);

console.log("MVP smoke flow passed.");
