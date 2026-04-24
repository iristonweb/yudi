# MVP E2E Readiness

## Target Scenario

`Login -> Deposit -> Buy -> Trade -> Delivered`

## Preconditions

- API and marketplace deployed or running locally.
- `ENABLE_BACKGROUND_WORKERS=true`.
- At least one available item in marketplace catalog.
- Test account has verified email and (if enabled) valid 2FA challenge flow.

## E2E Checklist

- [ ] Login via Steam OpenID succeeds and session cookie is set.
- [ ] Email verification code is requested and confirmed.
- [ ] Deposit intent is created and confirmed (`card` or `paypal` or `crypto`).
- [ ] Wallet available balance increases and ledger contains `deposit` entry.
- [ ] Trade can be created for an available marketplace item.
- [ ] Trade status transitions to `offer_sent` and then `completed`.
- [ ] Seller receives `trade_sale_hold` wallet credit entry.
- [ ] Buyer sees trade status in `/trades` and in notifications feed.
- [ ] Item status becomes `sold` or `withdrawn` according to flow.
- [ ] Support ticket can be created from `/support` and auto-response notification is visible.

## API Smoke Commands

- `GET /api/v1/auth/me`
- `POST /api/v1/wallet/deposit/intent`
- `POST /api/v1/wallet/deposit/confirm`
- `POST /api/v1/trading/trades`
- `POST /api/v1/trading/trades/:tradeId/confirm`
- `GET /api/v1/wallet/ledger`
- `GET /api/v1/notifications`

## Automated smoke command

- Public checks: `SMOKE_API_BASE_URL=https://<api-origin> pnpm smoke:release`
- Full authenticated flow: `SMOKE_API_BASE_URL=https://<api-origin> SMOKE_AUTH_TOKEN=<jwt> pnpm smoke:mvp`

## Release Gate

The MVP is considered ready only when all checklist items pass for one clean account and one repeated run without manual DB fixes.
