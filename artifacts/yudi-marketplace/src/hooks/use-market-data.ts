import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/http";

/** Public feed item of a completed trade (no user identity exposed). */
export type RecentTrade = {
  id: number;
  marketHashName: string;
  condition: string | null;
  iconUrl: string | null;
  rarity: string | null;
  isStatTrak: boolean;
  isSouvenir: boolean;
  totalPrice: number | null;
  completedAt: string | null;
};

export type RecentTradesPayload = {
  trades: RecentTrade[];
  stats: { trades24h: number };
};

/** Public player review shown on the landing page. */
export type PlayerReview = {
  id: number;
  rating: number;
  text: string;
  createdAt: string;
  author: { displayName: string; avatarUrl: string | null };
};

export type ReviewsPayload = {
  ready: boolean;
  reviews: PlayerReview[];
  aggregate: { count: number; averageRating: number | null };
};

export type OwnReviewPayload = {
  review: { rating: number; text: string; updatedAt: string } | null;
};

const RECENT_TRADES_QUERY_KEY = ["market", "recent-trades"];
const REVIEWS_QUERY_KEY = ["reviews", "public"];

export function getRecentTradesQueryKey(): unknown[] {
  return RECENT_TRADES_QUERY_KEY;
}

export function getReviewsQueryKey(): unknown[] {
  return REVIEWS_QUERY_KEY;
}

export function useRecentTrades() {
  return useQuery({
    queryKey: RECENT_TRADES_QUERY_KEY,
    queryFn: () => apiFetch<RecentTradesPayload>("/v1/market/recent-trades"),
    staleTime: 15_000,
    // The feed is the "live arena" signal on the landing page — refresh it.
    refetchInterval: 30_000,
  });
}

export function useReviews() {
  return useQuery({
    queryKey: REVIEWS_QUERY_KEY,
    queryFn: () => apiFetch<ReviewsPayload>("/v1/reviews?limit=12"),
    staleTime: 60_000,
  });
}

/** 7.15 → «7,15 $», 12 345.67 → «12 345,67 $» (ru-RU digits, lis-skins style). */
export function formatPriceUsd(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toLocaleString("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} $`;
}

/**
 * Russian plural agreement: 1 отзыв / 2 отзыва / 5 отзывов (also 21 → отзыв,
 * 11 → отзывов, 111 → отзывов). Pass the three grammatical forms.
 */
export function pluralRu(
  n: number,
  one: string,
  few: string,
  many: string,
): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/** Short wear badge the way marketplaces show it: FN / MW / FT / WW / BS. */
const WEAR_SHORT: Record<string, string> = {
  factory_new: "FN",
  minimal_wear: "MW",
  field_tested: "FT",
  well_worn: "WW",
  battle_scarred: "BS",
};

export function formatWearShort(condition: string | null | undefined): string {
  if (!condition) return "";
  return WEAR_SHORT[condition] ?? condition.slice(0, 2).toUpperCase();
}

/** «только что», «5 мин назад», «2 ч назад», «3 дн назад» — lis-skins style. */
export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (seconds < 60) return "только что";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  return `${Math.floor(hours / 24)} дн назад`;
}
