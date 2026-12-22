import { ApiError } from "@workspace/api-client-react";

/**
 * Shared inventory-sync helpers used by the dedicated /inventory page.
 * (The landing page no longer embeds the inventory — it links here.)
 */

/** Cached inventory older than this is treated as "last successful sync". */
export const STALE_INVENTORY_MS = 120_000;

export const INV_BADGE_CLASS =
  "text-[10px] font-mono px-1.5 py-0.5 rounded border border-border bg-card text-muted-foreground";

export const WEAR_LABELS: Record<string, string> = {
  factory_new: "Factory New",
  minimal_wear: "Minimal Wear",
  field_tested: "Field-Tested",
  well_worn: "Well-Worn",
  battle_scarred: "Battle-Scarred",
};

type Translate = (source: string, params?: Record<string, string | number>) => string;

export const getSyncErrorCode = (err: unknown): string | null => {
  if (err instanceof ApiError && err.data && typeof err.data === "object") {
    const code = (err.data as { code?: unknown }).code;
    if (typeof code === "string" && code.trim()) return code;
  }
  return null;
};

export const getSyncErrorMessage = (err: unknown, t: Translate): string => {
  if (getSyncErrorCode(err) === "STEAM_INVENTORY_RATE_LIMITED") {
    return t(
      "Steam ограничивает частоту запросов с сервера. Повторите синхронизацию через минуту.",
    );
  }
  if (err instanceof ApiError && err.data && typeof err.data === "object") {
    const maybeError = (err.data as { error?: unknown }).error;
    if (typeof maybeError === "string" && maybeError.trim()) {
      return maybeError;
    }
  }
  return err instanceof Error ? err.message : t("Синхронизация не удалась");
};

export const formatSyncTime = (iso: string, t: Translate): string => {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return t("неизвестно, когда");
  const minutes = Math.floor((Date.now() - ts) / 60_000);
  if (minutes < 1) return t("только что");
  if (minutes < 60) return t("{m} мин назад", { m: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("{h} ч назад", { h: hours });
  return t("{d} дн назад", { d: Math.floor(hours / 24) });
};

export const isStaleInventory = (cachedAt: string | null | undefined): boolean => {
  if (!cachedAt) return false;
  const ts = Date.parse(cachedAt);
  return Number.isFinite(ts) && Date.now() - ts > STALE_INVENTORY_MS;
};
