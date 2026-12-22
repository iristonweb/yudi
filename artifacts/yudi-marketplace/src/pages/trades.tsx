import { useListTrades } from "@workspace/api-client-react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { ArrowLeftRight } from "lucide-react";
import Layout from "@/components/layout";
import { QueryErrorState } from "@/components/query-state";
import { formatPriceUsd } from "@/hooks/use-market-data";
import { useI18n } from "@/lib/i18n";

const STATUS_COLORS: Record<string, string> = {
  pending: "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
  offer_sent: "text-blue-400 bg-blue-400/10 border-blue-400/20",
  accepted: "text-green-400 bg-green-400/10 border-green-400/20",
  declined: "text-red-400 bg-red-400/10 border-red-400/20",
  cancelled: "text-muted-foreground bg-muted/20 border-border",
  completed: "text-emerald-400 bg-emerald-400/10 border-emerald-400/20",
  failed: "text-red-500 bg-red-500/10 border-red-500/20",
  expired: "text-orange-400 bg-orange-400/10 border-orange-400/20",
};

/** RU display names for trade statuses; EN comes from the i18n dict. */
const STATUS_LABELS_RU: Record<string, string> = {
  pending: "Ожидание",
  offer_sent: "Оффер отправлен",
  accepted: "Принята",
  declined: "Отклонена",
  cancelled: "Отменена",
  completed: "Завершена",
  failed: "Ошибка",
  expired: "Истекла",
};

export default function Trades() {
  const { t } = useI18n();
  const { data, isLoading, isError, error, refetch } = useListTrades({
    limit: 20,
    offset: 0,
  });

  return (
    <Layout>
      <div className="space-y-6">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="hud-panel yudi-particles p-5 flex items-center justify-between scanline-overlay relative overflow-hidden"
        >
          <div>
            <p className="text-xs font-mono text-primary uppercase tracking-[0.32em] mb-2">
              YUDI TRADE LOG
            </p>
            <h1 className="text-xl font-bold tracking-tight flex items-center gap-3">
              <ArrowLeftRight className="h-5 w-5 text-primary" />
              {t("Центр управления сделками")}
            </h1>
            <p className="text-sm text-muted-foreground font-mono mt-1">
              {t("Активные и исторические исполнения — в одном журнале")}
            </p>
          </div>
          {data && (
            <span className="text-sm font-mono text-muted-foreground border border-primary/25 bg-primary/10 px-2 py-1 rounded shrink-0">
              {t("всего")}: {data.total}
            </span>
          )}
        </motion.div>

        {isLoading && (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-20 bg-card border border-border rounded animate-pulse"
              />
            ))}
          </div>
        )}

        {!isLoading && isError && (
          <QueryErrorState
            error={error}
            retryLabel={t("Повторить сделок")}
            onRetry={() => {
              void refetch();
            }}
          />
        )}

        {!isError && data && data.trades.length === 0 && (
          <div className="hud-panel p-12 text-center">
            <p className="text-muted-foreground font-mono text-sm">
              {t("Сделок пока нет. Загляните на маркет, чтобы начать торговать.")}
            </p>
            <Link href="/">
              <button className="mt-4 text-sm font-mono bg-primary text-primary-foreground px-4 py-2 rounded-md cta-glow">
                {t("Открыть маркетплейс")}
              </button>
            </Link>
          </div>
        )}

        {!isError && data && data.trades.length > 0 && (
          <div className="space-y-2">
            {data.trades.map((trade, idx) => (
              <motion.div
                key={trade.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(idx * 0.03, 0.25), duration: 0.3 }}
              >
                <Link href={`/trades/${trade.id}`}>
                  <div
                    className="hud-panel p-4 hover:border-primary/40 hover:translate-y-[-1px] transition-all cursor-pointer"
                    data-testid={`trade-row-${trade.id}`}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="shrink-0">
                          <span
                            className={`text-xs font-mono px-2 py-1 rounded border ${
                              trade.tradeType === "bot"
                                ? "text-primary bg-primary/10 border-primary/20"
                                : "text-accent-foreground bg-accent/10 border-accent/20"
                            }`}
                          >
                            {trade.tradeType.toUpperCase()}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="font-mono text-sm text-muted-foreground">
                            {t("Сделка")} #{trade.id}
                          </p>
                          <p className="text-xs text-muted-foreground font-mono">
                            {t("Предмет")} #{trade.itemId}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-6 shrink-0">
                        <div className="text-right hidden sm:block">
                          <p className="font-mono text-sm font-bold text-primary">
                            {formatPriceUsd(trade.totalPrice)}
                          </p>
                          <p className="text-xs text-muted-foreground font-mono">
                            {formatPriceUsd(trade.liquidityFee)} +{" "}
                            {formatPriceUsd(trade.spread)}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-mono px-2 py-1 rounded border ${
                            STATUS_COLORS[trade.status] ??
                            "text-muted-foreground bg-muted/10 border-border"
                          }`}
                        >
                          {t(
                            STATUS_LABELS_RU[trade.status] ??
                              trade.status.replace("_", " "),
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                </Link>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </Layout>
  );
}
