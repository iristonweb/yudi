import { useMemo, useState } from "react";
import { Link } from "wouter";
import Layout from "@/components/layout";
import {
  getSteamInventory,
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
import { useQueryClient } from "@tanstack/react-query";

const CS2_HEADER =
  "https://cdn.cloudflare.steamstatic.com/steam/apps/730/header.jpg";
const CS2_CAPSULE =
  "https://cdn.cloudflare.steamstatic.com/steam/apps/730/capsule_616x353.jpg";
const CS2_HERO =
  "https://cdn.cloudflare.steamstatic.com/steam/apps/730/library_hero.jpg";

const SORT_OPTIONS = [
  { value: ListMarketplaceItemsSort.price_asc, label: "Цена ↑" },
  { value: ListMarketplaceItemsSort.price_desc, label: "Цена ↓" },
  { value: ListMarketplaceItemsSort.name_asc, label: "Название" },
] as const;

const CATEGORY_OPTIONS = [
  "all",
  "Rifle",
  "Sniper Rifle",
  "Pistol",
  "Knife",
  "Other",
] as const;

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

  const listParams = useMemo(
    () => ({
      search: search.trim() || undefined,
      sort,
      category: typeFilter === "all" ? undefined : typeFilter,
      limit: 48,
      offset: 0,
    }),
    [search, sort, typeFilter],
  );

  const { data, isLoading, isError, error } = useListMarketplaceItems(listParams);
  useGetSteamInventory(me?.steamId ?? "");

  const refreshInventory = async () => {
    if (!me?.steamId) return;
    await queryClient.fetchQuery({
      queryKey: ["/api/v1/inventory-refresh", me.steamId],
      queryFn: () => getSteamInventory(me.steamId, { refresh: true }),
      staleTime: 0,
    });
    await queryClient.invalidateQueries({
      queryKey: getListMarketplaceItemsQueryKey(),
    });
  };

  const items = data?.items ?? [];

  return (
    <Layout>
      <div className="space-y-10">
        <div className="relative rounded-2xl overflow-hidden border border-border/80 min-h-[320px]">
          <img
            src={CS2_HERO}
            alt="Counter-Strike 2"
            className="absolute inset-0 w-full h-full object-cover object-center opacity-30"
          />
          <div className="absolute inset-0 hero-overlay" />
          <div className="relative p-8 md:p-12 max-w-3xl">
            <p className="text-xs font-mono text-primary uppercase tracking-[0.25em] mb-3">
              YUDI Immersive Trade Floor
            </p>
            <h1 className="text-4xl md:text-5xl font-bold tracking-tight mb-4 leading-tight">
              Track every skin.
              <br />
              Own every decision.
            </h1>
            <p className="text-muted-foreground font-mono text-sm md:text-base max-w-2xl">
              Real Steam inventory sync, transparent BOT/P2P pricing and a premium
              marketplace atmosphere designed for collectors, traders and knife hunters.
            </p>
            <div className="flex flex-wrap gap-3 mt-7">
              <Link href="/pricing">
                <button className="text-sm font-mono bg-primary text-primary-foreground px-4 py-2 rounded-md hover:opacity-90 transition-opacity">
                  Pricing Formula
                </button>
              </Link>
              {me ? (
                <button
                  type="button"
                  onClick={() => {
                    void refreshInventory();
                  }}
                  className="text-sm font-mono border border-primary/40 text-primary px-4 py-2 rounded-md hover:bg-primary/15 transition-colors"
                >
                  Refresh Steam Inventory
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
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="relative rounded-xl overflow-hidden border border-border/70 aspect-video group cursor-pointer">
            <img
              src={CS2_CAPSULE}
              alt="Counter-Strike 2"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-background/90 via-background/20 to-transparent" />
            <div className="absolute bottom-3 left-3">
              <p className="text-xs font-mono text-primary uppercase tracking-wider">
                Featured Game
              </p>
              <p className="font-bold text-sm">Counter-Strike 2</p>
            </div>
          </div>

          <div className="relative rounded-xl overflow-hidden border border-primary/20 bg-primary/5 aspect-video flex flex-col items-center justify-center gap-2 p-4">
            <div className="text-center space-y-1">
              <p className="text-4xl font-bold font-mono text-primary">$0</p>
              <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                Hidden Fees
              </p>
            </div>
            <div className="w-full border-t border-primary/20 pt-3 flex justify-around text-center">
              <div>
                <p className="text-lg font-bold font-mono">3%</p>
                <p className="text-xs font-mono text-muted-foreground">P2P Fee</p>
              </div>
              <div className="border-l border-border" />
              <div>
                <p className="text-lg font-bold font-mono">8%</p>
                <p className="text-xs font-mono text-muted-foreground">Bot Fee</p>
              </div>
              <div className="border-l border-border" />
              <div>
                <p className="text-lg font-bold font-mono">30m</p>
                <p className="text-xs font-mono text-muted-foreground">SLA</p>
              </div>
            </div>
          </div>

          <div className="relative rounded-xl overflow-hidden border border-border/70 aspect-video group cursor-pointer">
            <img
              src={CS2_HEADER}
              alt="CS2 Header"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-background/90 via-background/20 to-transparent" />
            <div className="absolute bottom-3 left-3">
              <p className="text-xs font-mono text-yellow-400 uppercase tracking-wider">
                5M+ Players
              </p>
              <p className="font-bold text-sm">Active CS2 Community</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: "24h Volume (demo)", value: "—" },
            { label: "Active Listings", value: String(data?.total ?? "—") },
            { label: "Bot fee (max)", value: "~8%" },
            { label: "P2P fee (max)", value: "~3%" },
          ].map(({ label, value }) => (
            <div key={label} className="market-panel p-4">
              <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                {label}
              </p>
              <p className="text-xl font-bold font-mono mt-1">{value}</p>
            </div>
          ))}
        </div>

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
            <h2 className="font-bold tracking-tight text-xl">Listings</h2>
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
                Нет доступных листингов. Запустите сидер предметов (scripts) или
                добавьте записи в таблицу items.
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

        <div className="market-panel overflow-hidden">
          <div className="relative h-24 overflow-hidden">
            <img
              src={CS2_HERO}
              alt="CS2"
              className="w-full h-full object-cover object-top opacity-20"
            />
            <div className="absolute inset-0 flex items-center px-6">
              <h2 className="font-bold tracking-tight text-lg">Как работает YUDI</h2>
            </div>
          </div>
          <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-6 text-sm font-mono">
            {[
              {
                step: "01",
                title: "Подключи Steam",
                desc: "Свяжи аккаунт через OpenID. Инвентарь синхронизируется автоматически.",
              },
              {
                step: "02",
                title: "Bot или P2P",
                desc: "Bot: мгновенная сделка, ~8% наценки. P2P: до 60 мин ожидания, ~3% наценки.",
              },
              {
                step: "03",
                title: "SLA-гарантия",
                desc: "30-минутный дедлайн на вывод. При нарушении — автоматическая компенсация.",
              },
            ].map(({ step, title, desc }) => (
              <div key={step} className="space-y-2">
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
