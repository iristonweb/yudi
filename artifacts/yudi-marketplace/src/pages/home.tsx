import { useMemo, useState } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import Layout from "@/components/layout";
import {
  ApiError,
  getSteamInventory,
  getGetSteamInventoryQueryKey,
  getGetMeQueryKey,
  getListMarketplaceItemsQueryKey,
  ListMarketplaceItemsSort,
  useGetMe,
  useGetSteamInventory,
  useListMarketplaceItems,
  type MarketplaceItem,
} from "@workspace/api-client-react";
import BuyTradeDialog from "@/components/buy-trade-dialog";
import MarketplaceItemCard from "@/components/marketplace-item-card";
import { hasStoredAuthToken } from "@/lib/auth";
import { toast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

const CS2_HERO =
  "https://cdn.cloudflare.steamstatic.com/steam/apps/730/library_hero.jpg";

const SORT_OPTIONS = [
  { value: ListMarketplaceItemsSort.price_asc, label: "Цена ↑" },
  { value: ListMarketplaceItemsSort.price_desc, label: "Цена ↓" },
  { value: ListMarketplaceItemsSort.name_asc, label: "Название" },
  { value: "newest", label: "Новизна" },
] as const;

const CATEGORY_OPTIONS = [
  "all",
  "Rifle",
  "Sniper Rifle",
  "Pistol",
  "Knife",
  "Other",
] as const;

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

export default function Home() {
  const queryClient = useQueryClient();
  const { data: me } = useGetMe({
    query: {
      queryKey: getGetMeQueryKey(),
      enabled: hasStoredAuthToken(),
      retry: false,
    },
  });
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] =
    useState<(typeof CATEGORY_OPTIONS)[number]>("all");
  const [tradeDisplay, setTradeDisplay] = useState<"all" | "bot" | "p2p">("bot");
  const [sort, setSort] = useState<(typeof SORT_OPTIONS)[number]["value"]>(
    ListMarketplaceItemsSort.price_asc,
  );
  const [buyItem, setBuyItem] = useState<MarketplaceItem | null>(null);
  const [syncInProgress, setSyncInProgress] = useState(false);
  const [priceMin, setPriceMin] = useState("");
  const [priceMax, setPriceMax] = useState("");
  const [wearFilter, setWearFilter] = useState("");
  const [rarityFilter, setRarityFilter] = useState("");

  const listParams = useMemo(
    () => ({
      search: search.trim() || undefined,
      sort,
      category: typeFilter === "all" ? undefined : typeFilter,
      priceMin: priceMin ? Number(priceMin) : undefined,
      priceMax: priceMax ? Number(priceMax) : undefined,
      floatMax:
        wearFilter === "factory_new"
          ? 0.07
          : wearFilter === "minimal_wear"
          ? 0.15
          : wearFilter === "field_tested"
          ? 0.38
          : undefined,
      floatMin:
        wearFilter === "minimal_wear"
          ? 0.07
          : wearFilter === "field_tested"
          ? 0.15
          : wearFilter === "well_worn"
          ? 0.38
          : wearFilter === "battle_scarred"
          ? 0.45
          : undefined,
      rarity: rarityFilter || undefined,
      limit: 48,
      offset: 0,
    }),
    [search, sort, typeFilter, priceMin, priceMax, wearFilter, rarityFilter],
  );

  const { data, isLoading, isError, error } = useListMarketplaceItems(listParams);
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

  const items = data?.items ?? [];
  const totalListingsLabel = isLoading ? "..." : data ? String(data.total) : "—";
  const visibleListingsLabel = isLoading ? "..." : String(items.length);

  return (
    <Layout>
      <div className="space-y-10">
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55 }}
          className="relative rounded-2xl overflow-hidden border border-primary/25 min-h-[360px] hud-panel"
        >
          <img
            src={CS2_HERO}
            alt="Counter-Strike 2"
            className="absolute inset-0 w-full h-full object-cover object-center opacity-35 scale-105"
          />
          <div className="absolute inset-0 hero-overlay" />
          <motion.div
            animate={{ y: [0, -7, 0] }}
            transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }}
            className="absolute top-6 right-6 hidden xl:flex flex-col gap-2 text-[11px] font-mono"
          >
            <span className="px-2 py-1 rounded border border-primary/30 bg-background/80 text-primary">
              LATENCY OK
            </span>
            <span className="px-2 py-1 rounded border border-yellow-400/30 bg-background/80 text-yellow-300">
              MARKET HOT
            </span>
          </motion.div>
          <div className="relative p-8 md:p-12 max-w-4xl">
            <p className="text-xs font-mono text-primary uppercase tracking-[0.32em] mb-3">
              YUDI LIVE TRADE ARENA
            </p>
            <h1 className="text-4xl md:text-6xl font-bold tracking-tight mb-4 leading-tight">
              Push faster.
              <br />
              <span className="gradient-text">Price smarter.</span>
            </h1>
            <p className="text-muted-foreground font-mono text-sm md:text-base max-w-2xl">
              Public CS2 marketplace listings with BOT and P2P execution paths.
              Sync updates your inventory data, while this page shows public catalog items.
            </p>
            <div className="flex flex-wrap gap-3 mt-7">
              <Link href="/pricing">
                <button className="text-sm font-mono bg-primary text-primary-foreground px-4 py-2 rounded-md cta-glow">
                  Open Pricing Matrix
                </button>
              </Link>
              {me ? (
                <button
                  type="button"
                  onClick={() => {
                    void refreshInventory();
                  }}
                  disabled={syncInProgress}
                  className="text-sm font-mono border border-primary/40 text-primary px-4 py-2 rounded-md hover:bg-primary/15 transition-colors"
                >
                  {syncInProgress ? "Syncing..." : "Sync Steam Inventory"}
                </button>
              ) : (
                <Link href="/auth">
                  <button className="text-sm font-mono border border-border text-muted-foreground px-4 py-2 rounded-md hover:text-foreground hover:border-primary/50 transition-colors">
                    Connect Steam
                  </button>
                </Link>
              )}
            </div>
          </div>
        </motion.section>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              label: "Catalog Listings",
              value: totalListingsLabel,
              note: "Public items currently available on marketplace",
            },
            {
              label: "Execution Lanes",
              value: "BOT + P2P",
              note: "Instant or low-fee path",
            },
            {
              label: "Response SLA",
              value: "30m",
              note: "Compensation-backed control",
            },
          ].map((card, idx) => (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: idx * 0.08 }}
              className="hud-panel p-5 scanline-overlay"
            >
              <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                {card.label}
              </p>
              <p className="text-2xl font-bold mt-2 gradient-text">{card.value}</p>
              <p className="text-xs font-mono text-muted-foreground mt-2">{card.note}</p>
            </motion.div>
          ))}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: "24h Volume (demo)", value: "—" },
            { label: "Visible on page", value: visibleListingsLabel },
            { label: "Bot fee (max)", value: "~8%" },
            { label: "P2P fee (max)", value: "~3%" },
          ].map(({ label, value }) => (
            <div key={label} className="market-panel p-4 reveal-rise">
              <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                {label}
              </p>
              <p className="text-xl font-bold font-mono mt-1">{value}</p>
            </div>
          ))}
        </div>

        {me && (
          <section className="space-y-4" data-testid="my-inventory-section">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="font-bold tracking-tight text-xl">
                Мой инвентарь Steam
              </h2>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono text-muted-foreground">
                  {myInventory
                    ? `${myInventory.totalCount} предметов`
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

        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск скинов..."
              className="flex-1 bg-card border border-border rounded px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary"
              data-testid="search-input"
            />
            <select
              value={sort}
              onChange={(e) =>
                setSort(e.target.value as (typeof SORT_OPTIONS)[number]["value"])
              }
              className="bg-card border border-border rounded px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary text-muted-foreground"
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              value={priceMin}
              onChange={(e) => setPriceMin(e.target.value)}
              placeholder="Мин. цена"
              className="bg-card border border-border rounded px-3 py-2 text-sm font-mono"
            />
            <input
              value={priceMax}
              onChange={(e) => setPriceMax(e.target.value)}
              placeholder="Макс. цена"
              className="bg-card border border-border rounded px-3 py-2 text-sm font-mono"
            />
            <select
              value={wearFilter}
              onChange={(e) => setWearFilter(e.target.value)}
              className="bg-card border border-border rounded px-3 py-2 text-sm font-mono text-muted-foreground"
            >
              <option value="">Износ: любой</option>
              <option value="factory_new">Factory New</option>
              <option value="minimal_wear">Minimal Wear</option>
              <option value="field_tested">Field-Tested</option>
              <option value="well_worn">Well-Worn</option>
              <option value="battle_scarred">Battle-Scarred</option>
            </select>
            <input
              value={rarityFilter}
              onChange={(e) => setRarityFilter(e.target.value)}
              placeholder="Редкость"
              className="bg-card border border-border rounded px-3 py-2 text-sm font-mono"
            />
          </div>

          <div className="flex flex-wrap gap-2 items-center">
            <span className="text-xs font-mono text-muted-foreground w-full sm:w-auto">
              Цена на карточке:
            </span>
            {(["all", "bot", "p2p"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTradeDisplay(t)}
                className={`text-xs font-mono px-3 py-1.5 rounded border transition-colors ${
                  tradeDisplay === t
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground border-border hover:border-primary/50"
                }`}
              >
                {t === "all" ? "Обе" : t.toUpperCase()}
              </button>
            ))}
            <div className="w-px bg-border mx-1 hidden sm:block h-6" />
            {CATEGORY_OPTIONS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`text-xs font-mono px-3 py-1.5 rounded border transition-colors ${
                  typeFilter === t
                    ? "bg-primary/20 text-primary border-primary/30"
                    : "bg-card text-muted-foreground border-border hover:border-primary/50"
                }`}
              >
                {t === "all" ? "Все типы" : t}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold tracking-tight text-xl">Marketplace Listings</h2>
            <span className="text-xs font-mono text-muted-foreground">
              {data ? `${items.length} из ${data.total}` : "…"}
            </span>
          </div>

          {isLoading && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div
                  key={i}
                  className="h-72 bg-card border border-border rounded-lg animate-pulse"
                />
              ))}
            </div>
          )}

          {isError && (
            <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-6 text-center">
              <p className="text-sm font-mono text-destructive">
                Не удалось загрузить каталог. Проверьте API и базу данных.
              </p>
              <p className="text-xs font-mono text-muted-foreground mt-2">
                {(error as Error)?.message ?? ""}
              </p>
            </div>
          )}

          {!isLoading && !isError && items.length === 0 && (
            <div className="bg-card border border-border rounded-lg p-12 text-center">
              <p className="text-muted-foreground font-mono text-sm">
                В публичном каталоге пока нет подходящих листингов. Проверьте фильтры
                или обновите данные инвентаря/листингов продавцов.
              </p>
            </div>
          )}

          {!isLoading && !isError && items.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {items.map((item) => (
                <MarketplaceItemCard
                  key={item.id}
                  item={item}
                  tradeDisplay={tradeDisplay}
                  onBuy={setBuyItem}
                />
              ))}
            </div>
          )}
        </div>

        <div className="market-panel overflow-hidden scanline-overlay">
          <div className="relative h-24 overflow-hidden bg-gradient-to-r from-primary/20 via-primary/5 to-amber-400/10">
            <div className="absolute inset-0 flex items-center px-6">
              <h2 className="font-bold tracking-tight text-lg">How YUDI Dominates Flow</h2>
            </div>
          </div>
          <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-6 text-sm font-mono">
            {[
              {
                step: "01",
                title: "Connect Steam",
                desc: "Secure OpenID handshake and immediate inventory mapping to the arena.",
              },
              {
                step: "02",
                title: "Choose Lane",
                desc: "BOT for instant execution, P2P for lower markup and tactical entry.",
              },
              {
                step: "03",
                title: "SLA Shield",
                desc: "Timed fulfillment windows with automatic compensation on violation.",
              },
            ].map(({ step, title, desc }) => (
              <div key={step} className="space-y-2 reveal-rise">
                <p className="text-primary font-bold text-2xl">{step}</p>
                <p className="font-bold text-foreground font-sans">{title}</p>
                <p className="text-muted-foreground text-xs leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {buyItem && (
        <BuyTradeDialog
          item={buyItem}
          open={!!buyItem}
          onOpenChange={(open) => {
            if (!open) setBuyItem(null);
          }}
        />
      )}
    </Layout>
  );
}
