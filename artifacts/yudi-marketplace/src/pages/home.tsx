import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { ArrowLeftRight, Percent, ShieldCheck, Zap } from "lucide-react";
import Layout from "@/components/layout";
import {
  getGetMeQueryKey,
  ListMarketplaceItemsSort,
  useGetMe,
  useListMarketplaceItems,
  type MarketplaceItem,
} from "@workspace/api-client-react";
import BuyTradeDialog from "@/components/buy-trade-dialog";
import MarketplaceItemCard from "@/components/marketplace-item-card";
import RecentTradesSection from "@/components/recent-trades";
import ReviewsSection from "@/components/reviews-section";
import { formatPriceUsd, useRecentTrades } from "@/hooks/use-market-data";
import { hasStoredAuthToken } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

const CS2_HERO =
  "https://cdn.cloudflare.steamstatic.com/steam/apps/730/library_hero.jpg";

/** RU source words for the hero typewriter; EN forms come from the dict. */
const HERO_WORDS_RU = ["быстрее.", "точнее.", "выгоднее."] as const;

const HERO_USP = [
  {
    icon: Zap,
    title: "BOT-исполнение",
    desc: "Мгновенный путь покупки через торгового бота",
  },
  {
    icon: ArrowLeftRight,
    title: "P2P-сделки",
    desc: "Прямой обмен между игроками с более низкой наценкой",
  },
  {
    icon: ShieldCheck,
    title: "SLA 30 минут",
    desc: "Автоматическая компенсация при просрочке окна исполнения",
  },
  {
    icon: Percent,
    title: "Открытая цена",
    desc: "Итоговая стоимость видна до подтверждения покупки",
  },
] as const;

/** Typewriter: types the current word, holds, deletes, moves to the next. */
function useTypewriter(
  words: readonly string[],
  typeMs = 90,
  holdMs = 1600,
  deleteMs = 40,
): string {
  const [wordIdx, setWordIdx] = useState(0);
  const [text, setText] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const word = words[wordIdx % words.length];
    let timer: number | undefined;

    if (!deleting) {
      if (text.length < word.length) {
        timer = window.setTimeout(
          () => setText(word.slice(0, text.length + 1)),
          typeMs,
        );
      } else {
        timer = window.setTimeout(() => setDeleting(true), holdMs);
      }
    } else if (text.length > 0) {
      timer = window.setTimeout(
        () => setText(word.slice(0, text.length - 1)),
        deleteMs,
      );
    } else {
      setDeleting(false);
      setWordIdx((i) => (i + 1) % words.length);
      return;
    }

    return () => window.clearTimeout(timer);
  }, [text, deleting, wordIdx, words, typeMs, holdMs, deleteMs]);

  return text;
}

/** Split «AK-47 | Slate (Field-Tested)» into weapon + skin lines. */
function splitHashName(hashName: string): { weapon: string; skin: string } {
  const parts = hashName.split(" | ");
  if (parts.length < 2) return { weapon: "", skin: hashName };
  return { weapon: parts[0], skin: parts.slice(1).join(" | ") };
}

const HERO_CARD_TILTS = [-2.5, 2, -1.5, 2.5] as const;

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

export default function Home() {
  const { t } = useI18n();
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
  const [priceMin, setPriceMin] = useState("");

  // Hero: rotating typewriter word + top-priced real listings + live trades stats.
  const heroWords = useMemo(
    () => HERO_WORDS_RU.map((word) => t(word)),
    [t],
  );
  const typedWord = useTypewriter(heroWords);
  const { data: tradesData } = useRecentTrades();
  const { data: featuredData } = useListMarketplaceItems({
    limit: 6,
    offset: 0,
    sort: ListMarketplaceItemsSort.price_desc,
  });
  const heroItems = useMemo(() => (featuredData?.items ?? []).slice(0, 4), [featuredData]);
  const marqueeItems = useMemo(
    () => (featuredData?.items ?? []).slice(0, 10),
    [featuredData],
  );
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
          className="relative rounded-2xl overflow-hidden border border-primary/25 min-h-[360px] xl:min-h-[440px] hud-panel yudi-particles"
        >
          <img
            src={CS2_HERO}
            alt="Counter-Strike 2"
            className="absolute inset-0 w-full h-full object-cover object-center opacity-30 scale-105"
          />
          <div className="absolute inset-0 hero-overlay" />

          {/* Floating top-priced listings — real API data, staggered drift. */}
          {heroItems.length > 0 && (
            <div className="absolute top-8 right-8 hidden xl:grid grid-cols-2 gap-4 w-[400px] pointer-events-none">
              {heroItems.map((item, idx) => {
                const { weapon, skin } = splitHashName(item.marketHashName);
                return (
                  <motion.div
                    key={item.id}
                    initial={{ opacity: 0, scale: 0.85, y: 14 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    transition={{ delay: 0.25 + idx * 0.12, duration: 0.5 }}
                    className="yudi-float-card rounded-xl border border-primary/25 bg-background/85 backdrop-blur p-3 shadow-[0_0_24px_hsl(var(--primary)/0.14)]"
                    style={
                      {
                        "--tilt": `${HERO_CARD_TILTS[idx % HERO_CARD_TILTS.length]}deg`,
                        animationDelay: `${idx * 0.7}s`,
                      } as React.CSSProperties
                    }
                  >
                    {item.iconUrl ? (
                      <img
                        src={item.iconUrl}
                        alt={item.marketHashName}
                        loading="lazy"
                        className="h-16 w-full object-contain mb-2"
                      />
                    ) : (
                      <div className="h-16 rounded bg-muted/30 mb-2" />
                    )}
                    <p className="text-[10px] font-mono text-muted-foreground leading-tight truncate">
                      {weapon}
                    </p>
                    <p className="text-xs font-medium leading-tight truncate">
                      {skin}
                    </p>
                    <p className="text-sm font-bold font-mono text-primary mt-1">
                      {formatPriceUsd(item.listedPrice)}
                    </p>
                  </motion.div>
                );
              })}
            </div>
          )}

          <div className="relative p-8 md:p-12 max-w-4xl min-h-[360px] xl:min-h-[440px] xl:max-w-[calc(100%-456px)] flex flex-col justify-center">
            <p className="text-xs font-mono text-primary uppercase tracking-[0.32em] mb-3">
              YUDI LIVE TRADE ARENA
            </p>
            <h1 className="text-4xl md:text-6xl font-bold tracking-tight mb-4 leading-tight">
              {t("Торгуй")} <span className="gradient-text yudi-cursor">{typedWord}</span>
            </h1>
            <p className="text-muted-foreground font-mono text-sm md:text-base max-w-2xl">
              {t(
                "CS2-маркетплейс с двумя путями исполнения — BOT и P2P. Синхронизируй инвентарь Steam и выставляй свои скины за минуты.",
              )}
            </p>
            <div className="flex flex-wrap gap-3 mt-7">
              <Link href="/pricing">
                <button className="text-sm font-mono bg-primary text-primary-foreground px-4 py-2 rounded-md cta-glow">
                  {t("Открыть ценовую матрицу")}
                </button>
              </Link>
              {me ? (
                <Link href="/inventory">
                  <button className="text-sm font-mono border border-primary/40 text-primary px-4 py-2 rounded-md hover:bg-primary/15 transition-colors">
                    {t("Открыть инвентарь")}
                  </button>
                </Link>
              ) : (
                <Link href="/auth">
                  <button className="text-sm font-mono border border-border text-muted-foreground px-4 py-2 rounded-md hover:text-foreground hover:border-primary/50 transition-colors">
                    {t("Подключить Steam")}
                  </button>
                </Link>
              )}
            </div>
          </div>

          {/* «Горячие лоты» ticker — real listings scrolling along the hero edge. */}
          {marqueeItems.length > 1 && (
            <div className="absolute bottom-0 inset-x-0 border-t border-primary/15 bg-background/70 backdrop-blur-sm">
              <div className="yudi-marquee py-2">
                <div className="yudi-marquee-track text-[11px] font-mono">
                  {[...marqueeItems, ...marqueeItems].map((item, i) => (
                    <span
                      key={`${item.id}-${i}`}
                      className="whitespace-nowrap text-muted-foreground"
                    >
                      <span className="text-foreground/90">{item.marketHashName}</span>
                      <span className="text-primary ml-2">
                        {formatPriceUsd(item.listedPrice)}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </motion.section>

        {/* Benefits — grounded in real lanes/SLA/pricing, lis-skins style row. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {HERO_USP.map(({ icon: Icon, title, desc }, idx) => (
            <motion.div
              key={title}
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: idx * 0.07, duration: 0.4 }}
              className="hud-panel p-4 flex items-start gap-3 reveal-rise min-w-0"
            >
              <span className="h-10 w-10 shrink-0 rounded-lg border border-primary/30 bg-primary/10 flex items-center justify-center">
                <Icon className="h-5 w-5 text-primary" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold">{t(title)}</p>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  {t(desc)}
                </p>
              </div>
            </motion.div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              label: t("Лотов в каталоге"),
              value: totalListingsLabel,
              note: t("Доступно сейчас на маркетплейсе"),
            },
            {
              label: t("Пути исполнения"),
              value: "BOT + P2P",
              note: t("Мгновенно или дешевле — выбирай сам"),
            },
            {
              label: t("SLA ответа"),
              value: t("30 мин"),
              note: t("Компенсация при просрочке — автоматом"),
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
            {
              label: t("Сделок за 24 ч"),
              value: tradesData ? String(tradesData.stats.trades24h) : "…",
            },
            { label: t("Лотов на странице"), value: visibleListingsLabel },
            { label: t("Комиссия бота (макс)"), value: "~8%" },
            { label: t("Комиссия P2P (макс)"), value: "~3%" },
          ].map(({ label, value }) => (
            <div key={label} className="market-panel p-4 reveal-rise">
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
              placeholder={t("Поиск скинов...")}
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
                  {t(o.label)}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              value={priceMin}
              onChange={(e) => setPriceMin(e.target.value)}
              placeholder={t("Мин. цена")}
              className="bg-card border border-border rounded px-3 py-2 text-sm font-mono"
            />
            <input
              value={priceMax}
              onChange={(e) => setPriceMax(e.target.value)}
              placeholder={t("Макс. цена")}
              className="bg-card border border-border rounded px-3 py-2 text-sm font-mono"
            />
            <select
              value={wearFilter}
              onChange={(e) => setWearFilter(e.target.value)}
              className="bg-card border border-border rounded px-3 py-2 text-sm font-mono text-muted-foreground"
            >
              <option value="">{t("Износ: любой")}</option>
              <option value="factory_new">Factory New</option>
              <option value="minimal_wear">Minimal Wear</option>
              <option value="field_tested">Field-Tested</option>
              <option value="well_worn">Well-Worn</option>
              <option value="battle_scarred">Battle-Scarred</option>
            </select>
            <input
              value={rarityFilter}
              onChange={(e) => setRarityFilter(e.target.value)}
              placeholder={t("Редкость")}
              className="bg-card border border-border rounded px-3 py-2 text-sm font-mono"
            />
          </div>

          <div className="flex flex-wrap gap-2 items-center">
            <span className="text-xs font-mono text-muted-foreground w-full sm:w-auto">
              {t("Цена на карточке:")}
            </span>
            {(["all", "bot", "p2p"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setTradeDisplay(mode)}
                className={`text-xs font-mono px-3 py-1.5 rounded border transition-colors ${
                  tradeDisplay === mode
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground border-border hover:border-primary/50"
                }`}
              >
                {mode === "all" ? t("Обе") : mode.toUpperCase()}
              </button>
            ))}
            <div className="w-px bg-border mx-1 hidden sm:block h-6" />
            {CATEGORY_OPTIONS.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setTypeFilter(cat)}
                className={`text-xs font-mono px-3 py-1.5 rounded border transition-colors ${
                  typeFilter === cat
                    ? "bg-primary/20 text-primary border-primary/30"
                    : "bg-card text-muted-foreground border-border hover:border-primary/50"
                }`}
              >
                {cat === "all" ? t("Все типы") : cat}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold tracking-tight text-xl">
              {t("Лоты маркетплейса")}
            </h2>
            <span className="text-xs font-mono text-muted-foreground">
              {data
                ? t("{shown} из {total}", {
                    shown: items.length,
                    total: data.total,
                  })
                : "…"}
            </span>
          </div>

          {isLoading && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => (
                <div
                  key={i}
                  className="h-44 sm:h-52 bg-card border border-border rounded-xl animate-pulse"
                />
              ))}
            </div>
          )}

          {isError && (
            <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-6 text-center">
              <p className="text-sm font-mono text-destructive">
                {t("Не удалось загрузить каталог. Проверьте API и базу данных.")}
              </p>
              <p className="text-xs font-mono text-muted-foreground mt-2">
                {(error as Error)?.message ?? ""}
              </p>
            </div>
          )}

          {!isLoading && !isError && items.length === 0 && (
            <div className="bg-card border border-border rounded-lg p-12 text-center">
              <p className="text-muted-foreground font-mono text-sm">
                {t(
                  "В публичном каталоге пока нет подходящих листингов. Проверьте фильтры или обновите данные инвентаря/листингов продавцов.",
                )}
              </p>
            </div>
          )}

          {!isLoading && !isError && items.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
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

        <RecentTradesSection />

        <ReviewsSection />

        <div className="market-panel overflow-hidden scanline-overlay">
          <div className="relative h-24 overflow-hidden bg-gradient-to-r from-primary/20 via-primary/5 to-amber-400/10">
            <div className="absolute inset-0 flex items-center px-6">
              <h2 className="font-bold tracking-tight text-lg">
                {t("Как проходит сделка в YUDI")}
              </h2>
            </div>
          </div>
          <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-6 text-sm font-mono">
            {[
              {
                step: "01",
                title: t("Подключи Steam"),
                desc: t(
                  "Безопасный OpenID-вход и мгновенное сопоставление инвентаря с ареной.",
                ),
              },
              {
                step: "02",
                title: t("Выбери путь"),
                desc: t(
                  "BOT для мгновенного исполнения, P2P — для более низкой наценки.",
                ),
              },
              {
                step: "03",
                title: t("SLA-щит"),
                desc: t(
                  "Таймированные окна исполнения с автоматической компенсацией при нарушении.",
                ),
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
