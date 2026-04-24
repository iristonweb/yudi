# Compliance Baseline

## Required Policies

- Terms of Service covering marketplace trades, payouts, disputes, and account sanctions.
- Privacy Policy including retention schedule for auth logs, risk flags, and support tickets.
- Refund and payout policy documenting holds, review windows, and chargeback handling.
- AML/KYC policy defining thresholds for mandatory review and account restrictions.
- Sanctions and geo restrictions policy with automated enforcement triggers.

## Operational Controls

- Maintain admin reviewer roster for `kyc_reviews`, `risk_flags`, and `payout_requests`.
- Review open high/critical risk flags at least every 2 hours.
- Keep immutable audit trail for moderation actions and payout decisions.
- Enforce least-privilege access via `ADMIN_USER_IDS` rotation process.

## Evidence Checklist

- Screenshot/log export of KYC approval and rejection flow.
- Queue health snapshot (`/api/v1/admin/queue`) with no unbounded dead-letter growth.
- Payout decision audit sample with risk note and reviewer ID.
- Incident report template for fraud and payout outages.
