import { AppError } from "./errors.js";

type PgLikeError = {
  code?: string;
  constraint?: string;
  detail?: string;
  cause?: unknown;
};

function asPgLikeError(input: unknown): PgLikeError | undefined {
  if (!input || typeof input !== "object") return undefined;
  const candidate = input as PgLikeError;
  if (typeof candidate.code === "string") return candidate;
  if (candidate.cause && typeof candidate.cause === "object") {
    const nested = candidate.cause as PgLikeError;
    if (typeof nested.code === "string") return nested;
  }
  return undefined;
}

export function mapKnownDbError(err: unknown): AppError | undefined {
  const pgErr = asPgLikeError(err);
  if (!pgErr?.code) return undefined;

  if (pgErr.code === "42P01" || pgErr.code === "42703" || pgErr.code === "42704") {
    return new AppError(
      "DB_SCHEMA_MISMATCH",
      "Database schema is out of date for this API build. Run db:push for the active DATABASE_URL.",
      503,
      {
        pgCode: pgErr.code,
      },
    );
  }

  if (pgErr.code === "42501") {
    return new AppError(
      "DB_PERMISSION_DENIED",
      "Database role is missing required privileges for this endpoint.",
      503,
      {
        pgCode: pgErr.code,
      },
    );
  }

  if (pgErr.code === "23503" && pgErr.constraint === "wallet_accounts_user_id_users_id_fk") {
    return new AppError(
      "WALLET_USER_NOT_PROVISIONED",
      "Wallet account bootstrap failed: authenticated user is missing in users table.",
      409,
      {
        pgCode: pgErr.code,
        constraint: pgErr.constraint,
      },
    );
  }

  if (pgErr.code === "23505" && pgErr.constraint === "uq_wallet_accounts_user_type_currency") {
    return new AppError(
      "WALLET_ACCOUNT_ALREADY_EXISTS",
      "Wallet account was created by a parallel request. Retry the action.",
      409,
      {
        pgCode: pgErr.code,
        constraint: pgErr.constraint,
      },
    );
  }

  return undefined;
}
