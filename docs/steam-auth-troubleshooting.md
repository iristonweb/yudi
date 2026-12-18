# Steam Login Troubleshooting — "signature not readable / auth fails"

Symptom: Steam redirects back, but login fails; frontend shows `AUTH_FAILED`,
or the flow dies before the app ever logs `Steam OpenID check_authentication`.

Root causes found during the 2026-12 audit, in order of probability:

## 1. Vercel Deployment Protection intercepts the callback (most likely)

Vercel project `yudi-api-server` had **"Vercel Authentication"** enabled for
production. Steam redirects the browser to:

```
https://<api-deployment-host>/api/v1/auth/steam/callback?openid.mode=id_res&openid.sig=...&openid.signed=...
```

Vercel answers with a **302 to its own login wall** before the Express app
receives anything — the `openid.*` parameters (including the signature) are
dropped, so the server can never "read" them. Verified with:

```bash
curl -i https://<api-deployment-host>/api/healthz
# -> 302 "Protected by Vercel Authentication"
```

**Fix (Vercel dashboard, per project):** Settings → Deployment Protection →
Production: `Standard` (or `Only Preview`), never `Vercel Authentication`.
A public marketplace API must be reachable anonymously.

## 2. Unstable `openid.return_to` (no pinned public API URL)

OpenID 2.0 requires `openid.return_to` to match **exactly** the URL that was
signed when the login started. The old code derived it from request headers,
which on Vercel is the **per-deployment hostname that changes on every deploy** —
any stale `VITE_API_BASE_URL` on the frontend then points to an old deployment
and Steam's strict check fails.

**Fix (already in code):** `GET /api/v1/auth/steam/url` now prefers the
`API_PUBLIC_URL` environment variable (no trailing slash) and falls back to the
request origin. In production set:

```
API_PUBLIC_URL=https://<stable-api-domain>
```

`validate-env.ts` asserts the value is a valid absolute URL when present.

## 3. CORS `FRONTEND_URL` mismatch blocks the first hop

If `FRONTEND_URL` in the api-server project does not equal the marketplace
origin (including scheme and host, no trailing slash), the browser's call to
`/api/v1/auth/steam/url` is denied by CORS and login never starts. This also
produced live 500s (`CORS origin denied` thrown as an unhandled error — now
converted to a header-less denial with a single warn log per origin).

**Fix:** set `FRONTEND_URL` to the exact production marketplace origin, and for
preview deployments allow them with e.g.

```
CORS_PREVIEW_ORIGIN_REGEX=^https:\/\/yudi-yudi-marketplace-.*\.vercel\.app$
```

## 4. Signature explicitly rejected by Steam

When Steam answers `is_valid:false`, the API now redirects the browser to
`/auth?error=STEAM_SIGNATURE_INVALID` (previously the vague `AUTH_FAILED`), and
logs the response body preview at warn level — check the api-server runtime
logs for `Steam OpenID check_authentication response not valid`.

Frequent practical reasons: params were altered in transit (proxy re-encoding),
the `openid.return_to` used for verification differs from the signed one, or a
corrupted redirect chain. Re-run login after fixing (1) and (2) first.

## Verification checklist after applying the fixes

1. `curl -i https://<api-domain>/api/healthz` → JSON, **no 302 login wall**.
2. `GET /api/v1/auth/steam/url` → `url` contains
   `openid.return_to=<API_PUBLIC_URL>/api/v1/auth/steam/callback`.
3. Complete a Steam login; success lands on `/auth` without an `error` param.
4. On failure, the frontend shows a *specific* message
   (`STEAM_SIGNATURE_INVALID` / `STEAM_VERIFY_FAILED`), not a generic one.

## 5. CONFIRMED code bugs (fixed 2026-12-18, commit "fix(auth): replay Steam OpenID ...")

Empirical findings while investigating the live failure:

- Steam's `check_authentication` endpoint answers normally from datacenter
  IPs (200 + `is_valid:false` kv body for a bogus sig) — IP blocking is NOT
  the cause. Production `/api/v1/auth/steam/url` already returned a stable
  `return_to` (`https://yudi-api-server.vercel.app/...`), and the deployed
  frontend bundle pins `VITE_API_BASE_URL` to that same domain, so
  `openid.return_to` consistency was OK.

Root-cause bugs in the verification code (present both on prod 5184b45 and
in main until this fix):

1. **`+` in `openid.sig` corrupted into a space.** The callback replayed
   parameters from Express's `req.query`, which is parsed by `qs`; `qs`
   decodes a literal `+` as a space (verified locally: `qs.parse('openid.sig=abc+def%2Bgh')`
   → `"abc def+gh"`). `openid.sig` is Base64 — a `+` appears in roughly half
   of signatures — so every such login was sent to Steam with a corrupted
   signature and Steam correctly answered `is_valid:false` → the user sees
   "signature not readable". **Fix:** `verifyOpenIdAssertion` now re-parses
   the RAW query string (`req.originalUrl`) with a decoder that preserves
   `+` (`decodeURIComponent(s.replace(/\+/g, '%2B'))`) and replays the exact
   bytes; falls back to `req.query` only if the raw URL is unavailable.
   Regression-tested: `"Rk+l9u/w=="` survives byte-for-byte.
2. **Only `/openid/id/` claimed_id accepted.** Steam also issues
   `openid.claimed_id` in the `https://steamcommunity.com/profiles/<steamid64>`
   shape (documented community-wide; several sites broke on it). The old
   regex matched only `/openid/id/`, so those logins failed before the
   signature was even checked. **Fix:** `extractSteamId` now accepts both
   shapes with an anchored 17-digit pattern.
3. **Missing early sanity checks.** `openid.ns`, `openid.op_endpoint` and
   presence of `openid.sig`/`openid.signed` are now validated before the
   round trip, and every Steam rejection logs a fingerprint of the received
   assertion (keys, signed list, sig length / whitespace / tail, ns,
   op_endpoint, return_to) so the next failure is diagnosable from runtime
   logs even on the 1-hour Hobby retention.

Deployment note: production was running 5184b45 (pre-fix); the fixes ship
with the next deploy of `main`.
