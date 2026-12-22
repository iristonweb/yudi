import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import Layout from "@/components/layout";
import { apiFetch } from "@/lib/http";
import { pluralRu } from "@/hooks/use-market-data";
import {
  ApiError,
  getSteamInventory,
  getGetSteamInventoryQueryKey,
  getListMarketplaceItemsQueryKey,
  useGetSteamInventory,
} from "@workspace/api-client-react";
import { toast } from "@/hooks/use-toast";

type Me = {
  id: number;
  displayName: string;
  steamId: string;
  avatarUrl?: string;
  kycStatus: string;
  email?: string;
};

type Trade = {
  id: number;
  status: string;
  tradeType: string;
  totalPrice: number;
  createdAt: string;
};

type LedgerEntry = {
  id: number;
  kind: string;
  direction: string;
  amount: number;
  createdAt: string;
};

const WEAR_LABELS: Record<string, string> = {
  factory_new: "Factory New",
  minimal_wear: "Minimal Wear",
  field_tested: "Field-Tested",
  well_worn: "Well-Worn",
  battle_scarred: "Battle-Scarred",
};

const INV_BADGE_CLASS =
  "text-[10px] font-mono px-1.5 py-0.5 rounded border border-border bg-card text-muted-foreground";

const INVENTORY_PREVIEW_LIMIT = 24;

/** Данные старше этого порога считаются «последним синком», а не свежими. */
const STALE_INVENTORY_MS = 120_000;

const getSyncErrorCode = (err: unknown): string | null => {
  if (err instanceof ApiError && err.data && typeof err.data === "object") {
    const code = (err.data as { code?: unknown }).code;
    if (typeof code === "string" && code.trim()) return code;
  }
  return null;
};

const getSyncErrorMessage = (err: unknown): string => {
  if (getSyncErrorCode(err) === "STEAM_INVENTORY_RATE_LIMITED") {
    return "Steam ограничивает частоту запросов с сервера. Повторите синхронизацию через минуту.";
  }
  if (err instanceof ApiError && err.data && typeof err.data === "object") {
    const maybeError = (err.data as { error?: unknown }).error;
    if (typeof maybeError === "string" && maybeError.trim()) {
      return maybeError;
    }
  }
  return err instanceof Error ? err.message : "Синхронизация не удалась";
};

const formatSyncTime = (iso: string): string => {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "неизвестно, когда";
  const minutes = Math.floor((Date.now() - ts) / 60_000);
  if (minutes < 1) return "только что";
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  return `${Math.floor(hours / 24)} дн назад`;
};

const isStaleInventory = (cachedAt: string | null | undefined): boolean => {
  if (!cachedAt) return false;
  const ts = Date.parse(cachedAt);
  return Number.isFinite(ts) && Date.now() - ts > STALE_INVENTORY_MS;
};

export default function CabinetPage() {
  const queryClient = useQueryClient();
  const [me, setMe] = useState<Me | null>(null);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [syncInProgress, setSyncInProgress] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const [profile, tradePayload, walletPayload] = await Promise.all([
          apiFetch<Me>("/v1/auth/me"),
          apiFetch<{ trades: Trade[] }>("/v1/trading/trades?limit=10"),
          apiFetch<{ entries: LedgerEntry[] }>("/v1/wallet/ledger?limit=10"),
        ]);
        setMe(profile);
        setTrades(tradePayload.trades);
        setLedger(walletPayload.entries);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load cabinet");
      }
    })();
  }, []);

  const {
    data: myInventory,
    isLoading: inventoryLoading,
    isError: inventorySyncFailed,
    error: inventorySyncErrorData,
  } = useGetSteamInventory(me?.steamId ?? "");

  const refreshInventory = async () => {
    if (!me?.steamId || syncInProgress) return;
    setSyncInProgress(true);
    try {
      const synced = await queryClient.fetchQuery({
        queryKey: getGetSteamInventoryQueryKey(me.steamId, { refresh: true }),
        queryFn: () => getSteamInventory(me.steamId, { refresh: true }),
        staleTime: 0,
      });
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: getGetSteamInventoryQueryKey(me.steamId),
        }),
        queryClient.invalidateQueries({
          queryKey: getListMarketplaceItemsQueryKey(),
        }),
      ]);
      const servedStale =
        synced.cached && isStaleInventory(synced.cachedAt ?? undefined);
      toast({
        title: servedStale
          ? "Показан последний успешный синк"
          : "Инвентарь Steam синхронизирован",
        description: servedStale
          ? "Steam ограничивает частоту запросов с сервера. Повторите синхронизацию через минуту."
          : `Загружено предметов: ${synced.totalCount}. Объявления на маркетплейсе обновлены.`,
      });
    } catch (err) {
      toast({
        title: "Не удалось синхронизировать инвентарь",
        description: getSyncErrorMessage(err),
        variant: "destructive",
      });
    } finally {
      setSyncInProgress(false);
    }
  };

  return (
    <Layout>
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="hud-panel p-5">
          <h1 className="text-2xl font-bold tracking-tight">Личный кабинет</h1>
          <p className="text-xs font-mono text-muted-foreground mt-2">
            Профиль, синхронизация инвентаря Steam, история сделок и кошелёк.
          </p>
        </div>
        {error && (
          <div className="border border-destructive/30 bg-destructive/10 rounded p-3 text-sm">
            {error}
          </div>
        )}
        {me && (
          <div className="market-panel p-4 flex items-center gap-4">
            {me.avatarUrl && (
              <img
                src={me.avatarUrl}
                alt={me.displayName}
                className="w-14 h-14 rounded-full"
              />
            )}
            <div>
              <p className="font-semibold">{me.displayName}</p>
              <p className="text-xs font-mono text-muted-foreground">
                {me.steamId}
              </p>
              <p className="text-xs font-mono text-muted-foreground">
                KYC: {me.kycStatus}
              </p>
            </div>
          </div>
        )}

        {me && (
          <section className="space-y-4" data-testid="cabinet-inventory-section">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="font-bold tracking-tight text-xl">
                Мой инвентарь Steam
              </h2>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono text-muted-foreground">
                  {myInventory
                    ? `${myInventory.totalCount} ${pluralRu(
                        myInventory.totalCount,
                        "предмет",
                        "предмета",
                        "предметов",
                      )}`
                    : inventoryLoading
                      ? "загрузка…"
                      : "синхронизация…"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void refreshInventory();
                  }}
                  disabled={syncInProgress}
                  className="text-xs font-mono border border-primary/40 text-primary px-3 py-1.5 rounded hover:bg-primary/15 transition-colors disabled:opacity-50"
                >
                  {syncInProgress ? "Синхронизация…" : "Синхронизировать"}
                </button>
              </div>
            </div>

            {inventorySyncFailed && !myInventory && (
              <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-4 text-sm">
                <p className="font-mono text-destructive">
                  {getSyncErrorMessage(inventorySyncErrorData)}
                </p>
                <p className="text-xs font-mono text-muted-foreground mt-2">
                  {getSyncErrorCode(inventorySyncErrorData) ===
                  "STEAM_INVENTORY_PRIVATE"
                    ? "Если инвентарь закрыт: Steam → Настройки → Конфиденциальность → «Инвентарь: Публичный», затем нажмите «Синхронизировать» ещё раз."
                    : getSyncErrorCode(inventorySyncErrorData) ===
                      "STEAM_INVENTORY_RATE_LIMITED"
                      ? "Подождите около минуты и нажмите «Синхронизировать» ещё раз — загрузится свежая версия."
                      : "Проверьте, что инвентарь Steam публичный, и нажмите «Синхронизировать» ещё раз."}
                </p>
              </div>
            )}

            {inventorySyncFailed && myInventory && (
              <div className="bg-primary/10 border border-primary/30 rounded-lg p-4 text-sm">
                <p className="font-mono text-primary">
                  {getSyncErrorMessage(inventorySyncErrorData)}
                </p>
                <p className="text-xs font-mono text-muted-foreground mt-2">
                  Показаны предметы последнего успешного синка
                  {myInventory.cachedAt
                    ? ` (${formatSyncTime(myInventory.cachedAt)})`
                    : ""}
                  . Подождите около минуты и синхронизируйте ещё раз.
                </p>
              </div>
            )}

            {isStaleInventory(myInventory?.cachedAt) &&
              !inventorySyncFailed &&
              myInventory &&
              myInventory.items.length > 0 && (
                <p className="text-xs font-mono text-muted-foreground">
                  Данные последнего успешного синка
                  {myInventory.cachedAt
                    ? ` — ${formatSyncTime(myInventory.cachedAt)}`
                    : ""}
                  .
                </p>
              )}

            {!inventorySyncFailed && myInventory && myInventory.items.length === 0 && (
              <div className="bg-card border border-border rounded-lg p-8 text-center">
                <p className="text-muted-foreground font-mono text-sm">
                  В инвентаре Steam не найдено предметов CS2. Убедитесь, что
                  инвентарь публичный, и нажмите «Синхронизировать».
                </p>
              </div>
            )}

            {myInventory && myInventory.items.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {myInventory.items
                  .slice(0, INVENTORY_PREVIEW_LIMIT)
                  .map((invItem) => (
                    <div
                      key={invItem.assetId}
                      className="market-panel p-3 flex flex-col gap-2"
                      title={invItem.marketHashName}
                    >
                      <div className="aspect-square rounded bg-card/60 flex items-center justify-center overflow-hidden">
                        {invItem.iconUrl ? (
                          <img
                            src={invItem.iconUrl}
                            alt={invItem.marketHashName}
                            className="w-full h-full object-contain"
                            loading="lazy"
                          />
                        ) : (
                          <span className="text-2xl">🎁</span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono leading-snug">
                        {invItem.marketHashName}
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {invItem.isStatTrak && (
                          <span className={INV_BADGE_CLASS}>ST™</span>
                        )}
                        {invItem.isSouvenir && (
                          <span className={INV_BADGE_CLASS}>Souvenir</span>
                        )}
                        {invItem.condition && (
                          <span className={INV_BADGE_CLASS}>
                            {WEAR_LABELS[invItem.condition] ?? invItem.condition}
                          </span>
                        )}
                        {invItem.rarity && (
                          <span className={INV_BADGE_CLASS}>{invItem.rarity}</span>
                        )}
                      </div>
                      {invItem.estimatedPrice != null && (
                        <p className="text-[11px] font-mono text-primary">
                          ${invItem.estimatedPrice.toFixed(2)}
                        </p>
                      )}
                    </div>
                  ))}
              </div>
            )}

            {myInventory && myInventory.items.length > INVENTORY_PREVIEW_LIMIT && (
              <p className="text-xs font-mono text-muted-foreground">
                Показаны первые {INVENTORY_PREVIEW_LIMIT} из{" "}
                {myInventory.totalCount} предметов.
              </p>
            )}
          </section>
        )}

        <div className="grid md:grid-cols-2 gap-4">
          <div className="market-panel p-4">
            <h2 className="font-semibold mb-3">Недавние сделки</h2>
            <div className="space-y-2">
              {trades.map((trade) => (
                <div key={trade.id} className="border border-border/70 rounded p-3 text-xs font-mono">
                  <p>#{trade.id} · {trade.tradeType}</p>
                  <p className="text-muted-foreground">{trade.status}</p>
                  <p>${trade.totalPrice.toFixed(2)}</p>
                </div>
              ))}
              {trades.length === 0 && (
                <p className="text-xs font-mono text-muted-foreground">
                  Сделок пока нет.
                </p>
              )}
            </div>
          </div>
          <div className="market-panel p-4">
            <h2 className="font-semibold mb-3">Кошелёк: последние записи</h2>
            <div className="space-y-2">
              {ledger.map((entry) => (
                <div key={entry.id} className="border border-border/70 rounded p-3 text-xs font-mono">
                  <p>{entry.kind} · {entry.direction}</p>
                  <p>${entry.amount.toFixed(2)}</p>
                </div>
              ))}
              {ledger.length === 0 && (
                <p className="text-xs font-mono text-muted-foreground">
                  Записей пока нет.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
