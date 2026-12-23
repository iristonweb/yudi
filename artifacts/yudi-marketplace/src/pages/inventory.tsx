import { useMemo, useState } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { PackageOpen, RefreshCw, Search, Tags } from "lucide-react";
import Layout from "@/components/layout";
import {
  getGetMeQueryKey,
  getSteamInventory,
  getGetSteamInventoryQueryKey,
  getListMarketplaceItemsQueryKey,
  useCreateSellerListing,
  useGetMe,
  useGetSteamInventory,
} from "@workspace/api-client-react";
import {
  formatPriceUsd,
  pluralRu,
} from "@/hooks/use-market-data";
import { hasStoredAuthToken } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import {
  formatSyncTime,
  getSyncErrorCode,
  getSyncErrorMessage,
  INV_BADGE_CLASS,
  isStaleInventory,
  WEAR_LABELS,
} from "@/lib/inventory-utils";
import { toast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

/** Split «AK-47 | Slate (Field-Tested)» into weapon + skin lines. */
function splitHashName(hashName: string): { weapon: string; skin: string } {
  const parts = hashName.split(" | ");
  if (parts.length < 2) return { weapon: "", skin: hashName };
  return { weapon: parts[0], skin: parts.slice(1).join(" | ") };
}

const WEAR_FILTER_OPTIONS = [
  "factory_new",
  "minimal_wear",
  "field_tested",
  "well_worn",
  "battle_scarred",
] as const;

export default function InventoryPage() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { data: me } = useGetMe({
    query: {
      queryKey: getGetMeQueryKey(),
      enabled: hasStoredAuthToken(),
      retry: false,
    },
  });
  const [search, setSearch] = useState("");
  const [wearFilter, setWearFilter] = useState("");
  const [syncInProgress, setSyncInProgress] = useState(false);
  /** Item pending the "list for sale" dialog: {item, suggested price}. */
  const [listingDraft, setListingDraft] = useState<{
    itemId: number;
    marketHashName: string;
    price: string;
  } | null>(null);

  const createListing = useCreateSellerListing();

  const {
    data: myInventory,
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

  const confirmListing = () => {
    if (!listingDraft) return;
    const price = Number(listingDraft.price);
    if (!Number.isFinite(price) || price <= 0) {
      toast({
        title: t("Введите корректную цену (положительное число)"),
        variant: "destructive",
      });
      return;
    }
    createListing.mutate(
      {
        data: { itemId: listingDraft.itemId, listedPrice: price },
      },
      {
        onSuccess: (item) => {
          setListingDraft(null);
          void queryClient.invalidateQueries({
            queryKey: getListMarketplaceItemsQueryKey(),
          });
          toast({
            title: t("Предмет выставлен на продажу"),
            description: `${item.marketHashName} — ${formatPriceUsd(price)}`,
          });
        },
        onError: (err) => {
          toast({
            title: t("Не удалось выставить на продажу"),
            description: err instanceof Error ? err.message : "",
            variant: "destructive",
          });
        },
      },
    );
  };

  const allItems = useMemo(() => myInventory?.items ?? [], [myInventory]);

  const filteredItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    return allItems.filter((item) => {
      if (wearFilter && item.condition !== wearFilter) return false;
      if (!query) return true;
      return item.marketHashName.toLowerCase().includes(query);
    });
  }, [allItems, search, wearFilter]);

  const estimatedTotal = useMemo(
    () =>
      allItems.reduce(
        (sum, item) => sum + (item.estimatedPrice != null ? Number(item.estimatedPrice) : 0),
        0,
      ),
    [allItems],
  );

  const syncError = inventorySyncFailed
    ? getSyncErrorCode(inventorySyncErrorData)
    : null;

  return (
    <Layout>
      <div className="space-y-8">
        {/* ===== Header: title, count, sync CTA ===== */}
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="hud-panel yudi-particles p-6 md:p-8 relative overflow-hidden"
        >
          <div className="flex items-start justify-between gap-4 flex-wrap relative">
            <div className="min-w-0">
              <p className="text-xs font-mono text-primary uppercase tracking-[0.32em] mb-2">
                YUDI STEAM VAULT
              </p>
              <h1 className="text-2xl md:text-3xl font-bold tracking-tight flex items-center gap-3 flex-wrap">
                <PackageOpen className="h-7 w-7 text-primary" />
                {t("Мой инвентарь Steam")}
              </h1>
              {me && (
                <p className="text-xs font-mono text-muted-foreground mt-2">
                  {myInventory
                    ? `${myInventory.totalCount} ${pluralRu(
                        myInventory.totalCount,
                        t("предмет"),
                        t("предмета"),
                        t("предметов"),
                      )}`
                    : t("синхронизация…")}
                  {myInventory?.cachedAt
                    ? ` — ${t("синк")}: ${formatSyncTime(myInventory.cachedAt, t)}`
                    : ""}
                </p>
              )}
            </div>
            {me && (
              <button
                type="button"
                onClick={() => {
                  void refreshInventory();
                }}
                disabled={syncInProgress}
                className="text-sm font-mono bg-primary text-primary-foreground px-4 py-2 rounded-md cta-glow disabled:opacity-60 inline-flex items-center gap-2"
              >
                <RefreshCw
                  className={`h-4 w-4 ${syncInProgress ? "animate-spin" : ""}`}
                />
                {syncInProgress ? t("Синхронизация…") : t("Синхронизировать")}
              </button>
            )}
          </div>

          {/* Stats strip */}
          {me && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-6">
              {[
                {
                  label: t("Всего предметов"),
                  value: myInventory ? String(myInventory.totalCount) : "…",
                },
                {
                  label: t("Показано"),
                  value: myInventory ? String(filteredItems.length) : "…",
                },
                {
                  label: t("Оценочная стоимость"),
                  value:
                    estimatedTotal > 0
                      ? formatPriceUsd(estimatedTotal)
                      : myInventory
                        ? "—"
                        : "…",
                },
                {
                  label: t("Статус"),
                  value: myInventory
                    ? isStaleInventory(myInventory.cachedAt)
                      ? t("кэш")
                      : t("свежий")
                    : inventorySyncFailed
                      ? t("ошибка")
                      : t("синхронизация…"),
                },
              ].map(({ label, value }) => (
                <div
                  key={label}
                  className="market-panel p-3 reveal-rise min-w-0"
                >
                  <p className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider truncate">
                    {label}
                  </p>
                  <p className="text-lg font-bold font-mono mt-1 truncate">
                    {value}
                  </p>
                </div>
              ))}
            </div>
          )}
        </motion.section>

        {/* ===== Not signed in ===== */}
        {!me && (
          <div className="bg-card border border-border rounded-lg p-12 text-center">
            <PackageOpen className="h-10 w-10 text-muted-foreground/50 mx-auto mb-4" />
            <p className="text-muted-foreground font-mono text-sm max-w-md mx-auto">
              {t(
                "Подключите Steam, чтобы увидеть свой инвентарь CS2, синхронизировать его и выставить предметы на продажу.",
              )}
            </p>
            <Link href="/auth">
              <button className="mt-5 text-sm font-mono bg-primary text-primary-foreground px-5 py-2 rounded-md cta-glow">
                {t("Подключить Steam")}
              </button>
            </Link>
          </div>
        )}

        {/* ===== Hard error (no cached data at all) ===== */}
        {me && inventorySyncFailed && !myInventory && (
          <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-5 text-sm">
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

        {/* ===== Soft warning (serving stale cached data) ===== */}
        {me && inventorySyncFailed && myInventory && (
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

        {/* ===== Stale-cache note ===== */}
        {me &&
          myInventory &&
          isStaleInventory(myInventory.cachedAt) &&
          !inventorySyncFailed &&
          allItems.length > 0 && (
            <p className="text-xs font-mono text-muted-foreground">
              {t("Данные последнего успешного синка")}
              {myInventory.cachedAt
                ? ` — ${formatSyncTime(myInventory.cachedAt, t)}`
                : ""}
              .
            </p>
          )}

        {/* ===== Empty inventory ===== */}
        {me && myInventory && allItems.length === 0 && !inventorySyncFailed && (
          <div className="bg-card border border-border rounded-lg p-12 text-center">
            <p className="text-muted-foreground font-mono text-sm max-w-lg mx-auto">
              {t(
                "В инвентаре Steam не найдено предметов CS2. Убедитесь, что инвентарь публичный, и нажмите «Синхронизировать».",
              )}
            </p>
          </div>
        )}

        {/* ===== Filters + grid ===== */}
        {me && allItems.length > 0 && (
          <>
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("Поиск по инвентарю...")}
                  className="w-full bg-card border border-border rounded px-3 py-2 pl-9 text-sm font-mono focus:outline-none focus:border-primary"
                />
              </div>
              <select
                value={wearFilter}
                onChange={(e) => setWearFilter(e.target.value)}
                className="bg-card border border-border rounded px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary text-muted-foreground sm:w-56"
              >
                <option value="">{t("Износ: любой")}</option>
                {WEAR_FILTER_OPTIONS.map((wear) => (
                  <option key={wear} value={wear}>
                    {WEAR_LABELS[wear]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              {filteredItems.map((invItem, idx) => {
                const { weapon, skin } = splitHashName(invItem.marketHashName);
                return (
                  <motion.div
                    key={invItem.assetId}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(idx * 0.02, 0.4), duration: 0.3 }}
                    className="market-panel p-3 flex flex-col gap-2 group hover:border-primary/40 transition-colors"
                    title={invItem.marketHashName}
                  >
                    <div className="aspect-square rounded bg-card/60 flex items-center justify-center overflow-hidden">
                      {invItem.iconUrl ? (
                        <img
                          src={invItem.iconUrl}
                          alt={invItem.marketHashName}
                          className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                          loading="lazy"
                        />
                      ) : (
                        <span className="text-2xl">🎁</span>
                      )}
                    </div>
                    <p className="text-[10px] font-mono text-muted-foreground leading-tight truncate">
                      {weapon}
                    </p>
                    <p className="text-[11px] font-medium leading-tight truncate">
                      {skin}
                    </p>
                    {invItem.estimatedPrice != null && (
                      <p className="text-xs font-bold font-mono text-primary">
                        {formatPriceUsd(Number(invItem.estimatedPrice))}
                      </p>
                    )}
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
                      {invItem.float != null && (
                        <span className={INV_BADGE_CLASS}>
                          {Number(invItem.float).toFixed(4)}
                        </span>
                      )}
                    </div>
                    {invItem.itemId > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setListingDraft({
                            itemId: invItem.itemId,
                            marketHashName: invItem.marketHashName,
                            price:
                              invItem.estimatedPrice != null
                                ? String(Number(invItem.estimatedPrice).toFixed(2))
                                : "",
                          })
                        }
                        className="mt-auto w-full flex items-center justify-center gap-1.5 text-[11px] font-mono border border-primary/40 text-primary px-2 py-1.5 rounded hover:bg-primary/15 transition-colors"
                      >
                        <Tags className="h-3.5 w-3.5" />
                        {t("Выставить на продажу")}
                      </button>
                    )}
                  </motion.div>
                );
              })}
            </div>

            {/* ===== List-for-sale dialog ===== */}
            {listingDraft && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm">
                <div className="hud-panel bg-card border border-primary/30 rounded-xl max-w-md w-full p-5 space-y-4 font-mono">
                  <h3 className="text-sm font-bold text-foreground">
                    {t("Выставить на продажу")}
                  </h3>
                  <p className="text-xs text-muted-foreground truncate">
                    {listingDraft.marketHashName}
                  </p>
                  <label className="block text-xs text-muted-foreground space-y-1.5">
                    {t("Цена, $")}
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={listingDraft.price}
                      onChange={(e) =>
                        setListingDraft({ ...listingDraft, price: e.target.value })
                      }
                      placeholder="0.00"
                      className="w-full bg-background border border-border rounded px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary"
                      autoFocus
                    />
                  </label>
                  <p className="text-[10px] text-muted-foreground/70 leading-relaxed">
                    {t(
                      "Покупатель увидит цену со всеми наценками (комиссия ликвидности и spread) — как в калькуляторе на /pricing.",
                    )}
                  </p>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setListingDraft(null)}
                      className="text-xs px-3 py-1.5 rounded border border-border text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {t("Отмена")}
                    </button>
                    <button
                      type="button"
                      onClick={confirmListing}
                      disabled={createListing.isPending}
                      className="text-xs px-3 py-1.5 rounded bg-primary text-primary-foreground font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
                    >
                      {createListing.isPending
                        ? t("Публикация…")
                        : t("Выставить на продажу")}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {filteredItems.length === 0 && (
              <div className="bg-card border border-border rounded-lg p-10 text-center">
                <p className="text-muted-foreground font-mono text-sm">
                  {t("Ничего не найдено по текущим фильтрам.")}
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </Layout>
  );
}
