import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Radio } from "lucide-react";
import {
  formatPriceUsd,
  formatRelativeTime,
  formatWearShort,
  useRecentTrades,
} from "@/hooks/use-market-data";
import { useI18n } from "@/lib/i18n";

const TRADES_BADGE_CLASS =
  "text-[10px] font-mono px-1.5 py-0.5 rounded border border-border bg-card text-muted-foreground";

/**
 * «Последние сделки» — live horizontal feed of completed trades,
 * auto-refreshed every 30 s via the shared recent-trades query.
 */
export default function RecentTradesSection() {
  const { t } = useI18n();
  const { data, isError } = useRecentTrades();
  const trades = useMemo(() => data?.trades ?? [], [data]);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateArrows = () => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  };

  useEffect(() => {
    updateArrows();
    const el = scrollerRef.current;
    if (!el) return;
    el.addEventListener("scroll", updateArrows, { passive: true });
    window.addEventListener("resize", updateArrows);
    return () => {
      el.removeEventListener("scroll", updateArrows);
      window.removeEventListener("resize", updateArrows);
    };
  }, [trades.length]);

  const scrollBy = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(el.clientWidth * 0.7, 240), behavior: "smooth" });
  };

  return (
    <section className="space-y-4" data-testid="recent-trades-section">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <h2 className="font-bold tracking-tight text-xl">
            {t("Последние сделки")}
          </h2>
          {trades.length > 0 && (
            <span className="flex items-center gap-1.5 text-[11px] font-mono text-primary border border-primary/30 bg-primary/10 rounded-full px-2.5 py-1 status-pulse">
              <Radio className="h-3 w-3" />
              LIVE
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {data?.stats && (
            <span className="text-xs font-mono text-muted-foreground mr-2">
              {t("сделок за 24 ч:")}{" "}
              <span className="text-foreground">{data.stats.trades24h}</span>
            </span>
          )}
          <button
            type="button"
            aria-label={t("Прокрутить влево")}
            onClick={() => scrollBy(-1)}
            disabled={!canScrollLeft}
            className="h-8 w-8 rounded border border-border flex items-center justify-center text-muted-foreground hover:text-primary hover:border-primary/50 transition-colors disabled:opacity-30 disabled:hover:text-muted-foreground disabled:hover:border-border"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label={t("Прокрутить вправо")}
            onClick={() => scrollBy(1)}
            disabled={!canScrollRight}
            className="h-8 w-8 rounded border border-border flex items-center justify-center text-muted-foreground hover:text-primary hover:border-primary/50 transition-colors disabled:opacity-30 disabled:hover:text-muted-foreground disabled:hover:border-border"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {isError ? (
        <div className="hud-panel p-5 text-sm font-mono text-muted-foreground">
          {t("Лента сделок временно недоступна — обновите страницу позже.")}
        </div>
      ) : trades.length === 0 ? (
        <div className="hud-panel p-6 text-center">
          <p className="font-mono text-sm text-muted-foreground">
            {t("Сделки скоро появятся — купите первый скин и откройте ленту.")}
          </p>
        </div>
      ) : (
        <div
          ref={scrollerRef}
          className="flex gap-3 overflow-x-auto pb-2 scroll-smooth [scrollbar-width:thin]"
        >
          {trades.map((trade, idx) => (
            <motion.article
              key={trade.id}
              initial={{ opacity: 0, y: 10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: Math.min(idx * 0.04, 0.3), duration: 0.35 }}
              className="market-panel p-4 shrink-0 w-[168px] flex flex-col gap-2 reveal-rise"
            >
              <div className="flex items-center justify-between gap-2">
                {formatWearShort(trade.condition) ? (
                  <span className={TRADES_BADGE_CLASS}>
                    {formatWearShort(trade.condition)}
                  </span>
                ) : (
                  <span />
                )}
                <span className="text-[10px] font-mono text-muted-foreground">
                  ×1
                </span>
              </div>
              {trade.iconUrl ? (
                <img
                  src={trade.iconUrl}
                  alt={trade.marketHashName}
                  loading="lazy"
                  className="h-20 w-full object-contain"
                />
              ) : (
                <div className="h-20 rounded bg-muted/30" />
              )}
              <div className="min-h-[34px]">
                <p className="text-[11px] font-mono text-muted-foreground leading-tight line-clamp-1">
                  {trade.isStatTrak ? "StatTrak™ " : ""}
                  {trade.marketHashName.split(" | ")[0] ?? trade.marketHashName}
                </p>
                <p className="text-xs font-medium leading-tight line-clamp-1">
                  {trade.marketHashName.split(" | ")[1] ?? trade.marketHashName}
                </p>
              </div>
              <div className="flex items-end justify-between gap-2 mt-auto">
                <p className="text-sm font-bold font-mono text-primary whitespace-nowrap">
                  {formatPriceUsd(trade.totalPrice)}
                </p>
                <p className="text-[10px] font-mono text-muted-foreground whitespace-nowrap">
                  {formatRelativeTime(trade.completedAt, t)}
                </p>
              </div>
            </motion.article>
          ))}
        </div>
      )}
    </section>
  );
}
