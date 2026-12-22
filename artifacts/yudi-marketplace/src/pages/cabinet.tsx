import { useEffect, useState } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import Layout from "@/components/layout";
import { apiFetch } from "@/lib/http";
import { formatPriceUsd, pluralRu } from "@/hooks/use-market-data";
import { useI18n } from "@/lib/i18n";
import {
  formatSyncTime,
  getSyncErrorCode,
  getSyncErrorMessage,
  INV_BADGE_CLASS,
  isStaleInventory,
  WEAR_LABELS,
} from "@/lib/inventory-utils";
import {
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

const INVENTORY_PREVIEW_LIMIT = 24;

export default function CabinetPage() {
  const { t } = useI18n();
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
        setError(err instanceof Error ? err.message : t("Failed to load cabinet"));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
          ? t("Показан последний успешный синк")
          : t("Инвентарь Steam синхронизирован"),
        description: servedStale
          ? t(
              "Steam ограничивает частоту запросов с сервера. Повторите синхронизацию через минуту.",
            )
          : t("Загружено предметов: {n}. Объявления на маркетплейсе обновлены.", {
              n: synced.totalCount,
            }),
      });
    } catch (err) {
      toast({
        title: t("Не удалось синхронизировать инвентарь"),
        description: getSyncErrorMessage(err, t),
        variant: "destructive",
      });
    } finally {
      setSyncInProgress(false);
    }
  };

  const syncError = inventorySyncFailed
    ? getSyncErrorCode(inventorySyncErrorData)
    : null;

  return (
    <Layout>
      <div className="max-w-5xl mx-auto space-y-6">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="hud-panel yudi-particles p-5 relative overflow-hidden"
        >
          <p className="text-xs font-mono text-primary uppercase tracking-[0.32em] mb-2">
            YUDI COMMAND CENTER
          </p>
          <h1 className="text-2xl font-bold tracking-tight">
            {t("Личный кабинет")}
          </h1>
          <p className="text-xs font-mono text-muted-foreground mt-2">
            {t(
              "Профиль, синхронизация инвентаря Steam, история сделок и кошелёк.",
            )}
          </p>
        </motion.div>

        {error && (
          <div className="border border-destructive/30 bg-destructive/10 rounded p-3 text-sm">
            {error}
          </div>
        )}

        {me && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08, duration: 0.4 }}
            className="market-panel p-4 flex items-center gap-4"
          >
            {me.avatarUrl && (
              <img
                src={me.avatarUrl}
                alt={me.displayName}
                className="w-14 h-14 rounded-full ring-1 ring-primary/40"
              />
            )}
            <div className="min-w-0">
              <p className="font-semibold truncate">{me.displayName}</p>
              <p className="text-xs font-mono text-muted-foreground">
                {me.steamId}
              </p>
              <p className="text-xs font-mono text-muted-foreground">
                KYC: <span className="text-primary">{me.kycStatus}</span>
              </p>
            </div>
            <Link
              href="/profile"
              className="ml-auto text-xs font-mono text-primary hover:text-primary/80 transition-colors shrink-0"
            >
              {t("Открыть профиль")} →
            </Link>
          </motion.div>
        )}

        {me && (
          <section className="space-y-4" data-testid="cabinet-inventory-section">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="font-bold tracking-tight text-xl">
                {t("Мой инвентарь Steam")}
              </h2>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono text-muted-foreground">
                  {myInventory
                    ? `${myInventory.totalCount} ${pluralRu(
                        myInventory.totalCount,
                        t("предмет"),
                        t("предмета"),
                        t("предметов"),
                      )}`
                    : inventoryLoading
                      ? t("загрузка…")
                      : t("синхронизация…")}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void refreshInventory();
                  }}
                  disabled={syncInProgress}
                  className="text-xs font-mono border border-primary/40 text-primary px-3 py-1.5 rounded hover:bg-primary/15 transition-colors disabled:opacity-50"
                >
                  {syncInProgress ? t("Синхронизация…") : t("Синхронизировать")}
                </button>
                <Link
                  href="/inventory"
                  className="text-xs font-mono text-muted-foreground hover:text-primary transition-colors"
                >
                  {t("Весь инвентарь")} →
                </Link>
              </div>
            </div>

            {inventorySyncFailed && !myInventory && (
              <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-4 text-sm">
                <p className="font-mono text-destructive">
                  {getSyncErrorMessage(inventorySyncErrorData, t)}
                </p>
                <p className="text-xs font-mono text-muted-foreground mt-2">
                  {syncError === "STEAM_INVENTORY_PRIVATE"
                    ? t(
                        "Если инвентарь закрыт: Steam → Настройки → Конфиденциальность → «Инвентарь: Публичный», затем нажмите «Синхронизировать» ещё раз.",
                      )
                    : syncError === "STEAM_INVENTORY_RATE_LIMITED"
                      ? t(
                          "Подождите около минуты и нажмите «Синхронизировать» ещё раз — загрузится свежая версия.",
                        )
                      : t(
                          "Проверьте, что инвентарь Steam публичный, и нажмите «Синхронизировать» ещё раз.",
                        )}
                </p>
              </div>
            )}

            {inventorySyncFailed && myInventory && (
              <div className="bg-primary/10 border border-primary/30 rounded-lg p-4 text-sm">
                <p className="font-mono text-primary">
                  {getSyncErrorMessage(inventorySyncErrorData, t)}
                </p>
                <p className="text-xs font-mono text-muted-foreground mt-2">
                  {t(
                    "Показаны предметы последнего успешного синка ({time}). Подождите около минуты и синхронизируйте ещё раз.",
                    {
                      time: myInventory.cachedAt
                        ? formatSyncTime(myInventory.cachedAt, t)
                        : t("неизвестно, когда"),
                    },
                  )}
                </p>
              </div>
            )}

            {isStaleInventory(myInventory?.cachedAt) &&
              !inventorySyncFailed &&
              myInventory &&
              myInventory.items.length > 0 && (
                <p className="text-xs font-mono text-muted-foreground">
                  {t("Данные последнего успешного синка")}
                  {myInventory.cachedAt
                    ? ` — ${formatSyncTime(myInventory.cachedAt, t)}`
                    : ""}
                  .
                </p>
              )}

            {!inventorySyncFailed &&
              myInventory &&
              myInventory.items.length === 0 && (
                <div className="bg-card border border-border rounded-lg p-8 text-center">
                  <p className="text-muted-foreground font-mono text-sm">
                    {t(
                      "В инвентаре Steam не найдено предметов CS2. Убедитесь, что инвентарь публичный, и нажмите «Синхронизировать».",
                    )}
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
                      className="market-panel p-3 flex flex-col gap-2 hover:border-primary/40 transition-colors"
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
                          {formatPriceUsd(Number(invItem.estimatedPrice))}
                        </p>
                      )}
                    </div>
                  ))}
              </div>
            )}

            {myInventory && myInventory.items.length > INVENTORY_PREVIEW_LIMIT && (
              <p className="text-xs font-mono text-muted-foreground">
                {t("Показаны первые {n} из {total} предметов.", {
                  n: INVENTORY_PREVIEW_LIMIT,
                  total: myInventory.totalCount,
                })}
              </p>
            )}
          </section>
        )}

        <div className="grid md:grid-cols-2 gap-4">
          <div className="market-panel p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold">{t("Недавние сделки")}</h2>
              <Link
                href="/trades"
                className="text-xs font-mono text-primary hover:text-primary/80 transition-colors"
              >
                {t("Все сделки")} →
              </Link>
            </div>
            <div className="space-y-2">
              {trades.map((trade) => (
                <div
                  key={trade.id}
                  className="border border-border/70 rounded p-3 text-xs font-mono flex items-center justify-between gap-3"
                >
                  <p className="min-w-0 truncate">
                    #{trade.id} · {trade.tradeType} ·{" "}
                    <span className="text-muted-foreground">{trade.status}</span>
                  </p>
                  <p className="text-primary font-bold shrink-0">
                    {formatPriceUsd(trade.totalPrice)}
                  </p>
                </div>
              ))}
              {trades.length === 0 && (
                <p className="text-xs font-mono text-muted-foreground">
                  {t("Сделок пока нет.")}
                </p>
              )}
            </div>
          </div>
          <div className="market-panel p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold">{t("Кошелёк: последние записи")}</h2>
              <Link
                href="/wallet"
                className="text-xs font-mono text-primary hover:text-primary/80 transition-colors"
              >
                {t("Кошелёк")} →
              </Link>
            </div>
            <div className="space-y-2">
              {ledger.map((entry) => (
                <div
                  key={entry.id}
                  className="border border-border/70 rounded p-3 text-xs font-mono flex items-center justify-between gap-3"
                >
                  <p className="min-w-0 truncate">
                    {entry.kind} ·{" "}
                    <span className="text-muted-foreground">
                      {entry.direction}
                    </span>
                  </p>
                  <p className="font-bold shrink-0">
                    {formatPriceUsd(entry.amount)}
                  </p>
                </div>
              ))}
              {ledger.length === 0 && (
                <p className="text-xs font-mono text-muted-foreground">
                  {t("Записей пока нет.")}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
