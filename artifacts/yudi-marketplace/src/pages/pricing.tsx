import { useState } from "react";
import {
  ApiError,
  calculatePrice,
  useGetPriceAuditLogs,
  getGetPriceAuditLogsQueryKey,
  type PriceBreakdown,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import Layout from "@/components/layout";
import { useI18n } from "@/lib/i18n";
import { QueryErrorState } from "@/components/query-state";

export default function Pricing() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [marketHashName, setMarketHashName] = useState("AK-47 | Redline (Field-Tested)");
  const [tradeType, setTradeType] = useState<"bot" | "p2p">("bot");
  const [basePrice, setBasePrice] = useState("25.00");
  const [result, setResult] = useState<PriceBreakdown | null>(null);
  const [comparePreview, setComparePreview] = useState<{
    bot: number;
    p2p: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [calculating, setCalculating] = useState(false);

  const {
    data: auditLogs,
    isError: isAuditError,
    error: auditError,
    refetch: refetchAudit,
  } = useGetPriceAuditLogs({ limit: 10, offset: 0 });

  const handleCalculate = async () => {
    setError(null);
    const base = parseFloat(basePrice) || undefined;
    if (!marketHashName) return;
    setCalculating(true);
    try {
      const [bot, p2p, selected] = await Promise.all([
        calculatePrice({ marketHashName, tradeType: "bot", marketBasePrice: base }),
        calculatePrice({ marketHashName, tradeType: "p2p", marketBasePrice: base }),
        calculatePrice({ marketHashName, tradeType, marketBasePrice: base }),
      ]);
      setComparePreview({ bot: bot.finalPrice, p2p: p2p.finalPrice });
      setResult(selected);
      await queryClient.invalidateQueries({ queryKey: getGetPriceAuditLogsQueryKey() });
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setError("Нужна авторизация для расчёта цен.");
      } else {
        setError("Ошибка расчёта. Проверь данные и попробуй снова.");
      }
    } finally {
      setCalculating(false);
    }
  };

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-8">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="hud-panel p-5 scanline-overlay"
        >
          <h1 className="text-xl font-bold tracking-tight">{t("Transparent Pricing Engine")}</h1>
          <p className="text-sm text-muted-foreground font-mono mt-1">
            Каждая цена рассчитывается по детерминированной формуле — без скрытых сборов
          </p>
        </motion.div>

        {/* Formula explanation */}
        <div className="hud-panel p-5 space-y-4">
          <h2 className="text-xs font-mono text-muted-foreground uppercase tracking-wider">{t("Pricing Formula")}</h2>
          <div className="font-mono text-sm bg-background/50 rounded border border-border p-3">
            <span className="text-foreground">final_price</span>
            <span className="text-muted-foreground"> = </span>
            <span className="text-blue-400">market_base</span>
            <span className="text-muted-foreground"> + </span>
            <span className="text-yellow-400">liquidity_fee</span>
            <span className="text-muted-foreground"> + </span>
            <span className="text-orange-400">spread</span>
          </div>
          <div className="grid grid-cols-2 gap-4 text-xs font-mono">
            <div className="bg-background/50 rounded border border-primary/20 p-3 space-y-2">
              <p className="text-primary font-bold">⚡ Bot Trade</p>
              <div className="space-y-1 text-muted-foreground">
                <div className="flex justify-between">
                  <span>{t("Liquidity fee")}</span><span className="text-yellow-400">3%</span>
                </div>
                <div className="flex justify-between">
                  <span>{t("Spread")}</span><span className="text-orange-400">5%</span>
                </div>
                <div className="flex justify-between border-t border-border pt-1 text-foreground">
                  <span>{t("Итого наценка")}</span><span>~8%</span>
                </div>
              </div>
              <p className="text-muted-foreground">{t("Мгновенное исполнение")}</p>
            </div>
            <div className="bg-background/50 rounded border border-yellow-400/20 p-3 space-y-2">
              <p className="text-yellow-400 font-bold">🤝 P2P Trade</p>
              <div className="space-y-1 text-muted-foreground">
                <div className="flex justify-between">
                  <span>{t("Liquidity fee")}</span><span className="text-yellow-400">1%</span>
                </div>
                <div className="flex justify-between">
                  <span>{t("Spread")}</span><span className="text-orange-400">2%</span>
                </div>
                <div className="flex justify-between border-t border-border pt-1 text-foreground">
                  <span>{t("Итого наценка")}</span><span>~3%</span>
                </div>
              </div>
              <p className="text-muted-foreground">{t("До 60 мин ожидания")}</p>
            </div>
          </div>
        </div>

        {comparePreview && parseFloat(basePrice) > 0 && (
          <div className="hud-panel p-5 space-y-3">
            <h2 className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
              Быстрое сравнение для ${parseFloat(basePrice).toFixed(2)} (API)
            </h2>
            <div className="grid grid-cols-2 gap-3 font-mono text-sm">
              <div className="text-center p-3 rounded border border-primary/20 bg-primary/5">
                <p className="text-xs text-muted-foreground mb-1">Bot</p>
                <p className="text-lg font-bold text-primary">
                  ${comparePreview.bot.toFixed(2)}
                </p>
              </div>
              <div className="text-center p-3 rounded border border-yellow-400/20 bg-yellow-400/5">
                <p className="text-xs text-muted-foreground mb-1">P2P</p>
                <p className="text-lg font-bold text-yellow-400">
                  ${comparePreview.p2p.toFixed(2)}
                </p>
              </div>
            </div>
            <p className="text-xs font-mono text-muted-foreground text-center">
              Экономия через P2P:{" "}
              <span className="text-emerald-400">
                ${(comparePreview.bot - comparePreview.p2p).toFixed(2)}
              </span>
            </p>
          </div>
        )}

        {/* Calculator */}
        <div className="hud-panel p-5 space-y-4">
          <h2 className="text-xs font-mono text-muted-foreground uppercase tracking-wider">{t("Калькулятор цены")}</h2>

          <div className="space-y-3">
            <div>
              <label className="text-xs font-mono text-muted-foreground">{t("Название скина")}</label>
              <input
                type="text"
                value={marketHashName}
                onChange={(e) => setMarketHashName(e.target.value)}
                className="w-full mt-1 bg-background border border-border rounded px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary"
                data-testid="price-item-name"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-mono text-muted-foreground">{t("Base Price ($)")}</label>
                <input
                  type="number"
                  value={basePrice}
                  onChange={(e) => setBasePrice(e.target.value)}
                  min="0.01"
                  step="0.01"
                  className="w-full mt-1 bg-background border border-border rounded px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary"
                  data-testid="price-base-price"
                />
              </div>
              <div>
                <label className="text-xs font-mono text-muted-foreground">{t("Trade Type")}</label>
                <div className="flex gap-2 mt-1">
                  {(["bot", "p2p"] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setTradeType(t)}
                      className={`flex-1 py-2 text-sm font-mono rounded border transition-colors ${
                        tradeType === t
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-background text-muted-foreground border-border hover:border-primary/50"
                      }`}
                    >
                      {t.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {error && (
              <div className="bg-destructive/10 border border-destructive/20 rounded p-2 text-xs font-mono text-destructive">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleCalculate()}
              disabled={calculating || !marketHashName || !basePrice}
              className="w-full bg-primary text-primary-foreground py-2 rounded font-mono text-sm cta-glow disabled:opacity-50"
              data-testid="calculate-price-btn"
            >
              {calculating ? "Calculating..." : "Calculate Price"}
            </button>
          </div>

          {result && (
            <div className="bg-background/50 rounded border border-border p-4 space-y-2 font-mono text-sm animate-in fade-in">
              <div className="flex justify-between text-muted-foreground">
                <span>{t("Market base")}</span>
                <span className="text-blue-400">${result.marketBasePrice.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Liquidity fee ({(result.liquidityFeePercent * 100).toFixed(0)}%)</span>
                <span className="text-yellow-400">+${result.liquidityFee.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Spread ({(result.spreadPercent * 100).toFixed(0)}%)</span>
                <span className="text-orange-400">+${result.spread.toFixed(2)}</span>
              </div>
              <div className="border-t border-border pt-2 flex justify-between font-bold">
                <span>{t("Final price")}</span>
                <span className="text-primary text-lg">${result.finalPrice.toFixed(2)}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Source: {result.priceSource} ·{" "}
                {new Date(result.calculatedAt).toLocaleTimeString()}
              </p>
            </div>
          )}
        </div>

        {/* Audit log */}
        {isAuditError && (
          <QueryErrorState
            error={auditError}
            retryLabel="Retry audit logs"
            onRetry={() => {
              void refetchAudit();
            }}
          />
        )}

        {!isAuditError && auditLogs && auditLogs.logs.length > 0 && (
          <div className="hud-panel p-5 space-y-4">
            <h2 className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
              Audit Log (последние расчёты)
            </h2>
            <div className="space-y-2">
              {auditLogs.logs.map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between text-xs font-mono border-b border-border/50 pb-2"
                  data-testid={`audit-log-${log.id}`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-foreground">{log.marketHashName}</p>
                    <p className="text-muted-foreground">
                      {log.tradeType.toUpperCase()} · {new Date(log.calculatedAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="text-right shrink-0 pl-4">
                    <p className="text-primary">${log.finalPrice.toFixed(2)}</p>
                    <p className="text-muted-foreground">base: ${log.marketBasePrice.toFixed(2)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
