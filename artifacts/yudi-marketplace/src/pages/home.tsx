import { useState, useMemo } from "react";
import { Link } from "wouter";
import Layout from "@/components/layout";
import {
  ListMarketplaceItemsSort,
  useListMarketplaceItems,
  type MarketplaceItem,
} from "@workspace/api-client-react";
import BuyTradeDialog from "@/components/buy-trade-dialog";

const CDN_BASE = "https://community.cloudflare.steamstatic.com/economy/image";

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
  "Other",
] as const;

function iconUrl(full: string | null | undefined): string | null {
  if (!full) return null;
  if (full.startsWith("http")) return full;
  return `${CDN_BASE}/${full}`;
}

function conditionLabel(c: string | null | undefined): string {
  if (!c) return "";
  return c
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function shortTitle(marketHashName: string): { title: string; sub: string } {
  const parts = marketHashName.split("|").map((s) => s.trim());
  if (parts.length >= 2) {
    return { title: parts[0] ?? marketHashName, sub: parts[1] ?? "" };
  }
  return { title: marketHashName, sub: "" };
}

export default function Home() {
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

  const items = data?.items ?? [];

  return (
    <Layout>
      <div className="space-y-8">
        <div className="relative rounded-xl overflow-hidden border border-border min-h-[240px]">
          <img
            src={CS2_HERO}
            alt="Counter-Strike 2"
            className="absolute inset-0 w-full h-full object-cover object-center opacity-30"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-background via-background/80 to-transparent" />
          <div className="relative p-8 md:p-12 max-w-2xl">
            <p className="text-xs font-mono text-primary uppercase tracking-widest mb-2">
              CS2 Skin Marketplace
            </p>
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight mb-3 leading-tight">
              Trade with full
              <br />
              transparency.
            </h1>
            <p className="text-muted-foreground font-mono text-sm max-w-lg">
              Every price calculated by a deterministic formula: base + liquidity_fee +
              spread. No surprises. Bot trades execute instantly. P2P trades save you up to
              5%.
            </p>
            <div className="flex gap-3 mt-6">
              <Link href="/pricing">
                <button className="text-sm font-mono bg-primary text-primary-foreground px-4 py-2 rounded hover:opacity-90 transition-opacity">
                  See Pricing
                </button>
              </Link>
              <Link href="/auth">
                <button className="text-sm font-mono border border-border text-muted-foreground px-4 py-2 rounded hover:text-foreground hover:border-primary/50 transition-colors">
                  Connect Steam
                </button>
              </Link>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="relative rounded-lg overflow-hidden border border-border aspect-video group cursor-pointer">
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

          <div className="relative rounded-lg overflow-hidden border border-primary/20 bg-primary/5 aspect-video flex flex-col items-center justify-center gap-2 p-4">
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

          <div className="relative rounded-lg overflow-hidden border border-border aspect-video group cursor-pointer">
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
            <div key={label} className="bg-card border border-border rounded-lg p-4">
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
            <h2 className="font-bold tracking-tight">Listings</h2>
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
              {items.map((item) => {
                const { title, sub } = shortTitle(item.marketHashName);
                const wear = conditionLabel(item.condition);
                const img = iconUrl(item.iconUrl);
                const priceBot = item.previewBotTotal;
                const priceP2p = item.previewP2pTotal;
                const priceMain =
                  tradeDisplay === "p2p"
                    ? priceP2p
                    : tradeDisplay === "bot"
                      ? priceBot
                      : priceBot;

                return (
                  <div
                    key={item.id}
                    className="bg-card border border-border rounded-lg overflow-hidden group hover:border-primary/40 transition-colors"
                    data-testid={`item-card-${item.id}`}
                  >
                    <Link href={`/items/${item.id}`}>
                      <div className="aspect-[4/3] bg-gradient-to-br from-background to-card/80 relative flex items-center justify-center overflow-hidden cursor-pointer">
                        {img ? (
                          <img
                            src={img}
                            alt={item.marketHashName}
                            className="w-40 h-40 object-contain group-hover:scale-110 transition-transform duration-300 drop-shadow-lg"
                            onError={(e) => {
                              (e.target as HTMLImageElement).style.display = "none";
                            }}
                          />
                        ) : (
                          <span className="text-xs text-muted-foreground font-mono">
                            No image
                          </span>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-card/60 pointer-events-none" />
                        <div className="absolute top-2 right-2 flex gap-1">
                          <span className="text-xs font-mono px-2 py-1 rounded border text-primary bg-primary/10 border-primary/20">
                            BOT ${priceBot.toFixed(0)}
                          </span>
                          <span className="text-xs font-mono px-2 py-1 rounded border text-yellow-400 bg-yellow-400/10 border-yellow-400/20">
                            P2P ${priceP2p.toFixed(0)}
                          </span>
                        </div>
                        <div className="absolute top-2 left-2">
                          <span className="text-xs font-mono text-muted-foreground bg-background/70 px-1.5 py-0.5 rounded">
                            {item.weaponCategory}
                          </span>
                        </div>
                      </div>
                    </Link>
                    <div className="p-4 space-y-2">
                      <div>
                        <p className="font-medium text-sm">{title}</p>
                        <p className="text-xs text-muted-foreground font-mono">
                          {[sub, wear].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <div className="flex items-center justify-between pt-1 gap-2">
                        <div className="font-mono font-bold text-primary text-sm">
                          {tradeDisplay === "all" ? (
                            <span>
                              ${priceBot.toFixed(2)}{" "}
                              <span className="text-yellow-400 text-xs font-normal">
                                / ${priceP2p.toFixed(2)} P2P
                              </span>
                            </span>
                          ) : (
                            <span>${priceMain.toFixed(2)}</span>
                          )}
                        </div>
                        <button
                          type="button"
                          className="text-xs font-mono bg-primary/10 text-primary px-3 py-1.5 rounded border border-primary/20 hover:bg-primary hover:text-primary-foreground transition-colors shrink-0"
                          onClick={() => setBuyItem(item)}
                        >
                          Buy
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-card border border-border rounded-lg overflow-hidden">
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
