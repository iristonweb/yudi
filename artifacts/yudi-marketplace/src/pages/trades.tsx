import { useListTrades } from "@workspace/api-client-react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import Layout from "@/components/layout";
import { QueryErrorState } from "@/components/query-state";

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

export default function Trades() {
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
          className="hud-panel p-5 flex items-center justify-between scanline-overlay"
        >
          <div>
            <h1 className="text-xl font-bold tracking-tight">Trades Command Center</h1>
            <p className="text-sm text-muted-foreground font-mono mt-1">
              Track active and historical executions
            </p>
          </div>
          {data && (
            <span className="text-sm font-mono text-muted-foreground border border-primary/25 bg-primary/10 px-2 py-1 rounded">
              {data.total} total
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
            retryLabel="Retry trades"
            onRetry={() => {
              void refetch();
            }}
          />
        )}

        {!isError && data && data.trades.length === 0 && (
          <div className="hud-panel p-12 text-center">
            <p className="text-muted-foreground font-mono text-sm">
              No trades yet. Visit the marketplace to start trading.
            </p>
            <Link href="/">
              <button className="mt-4 text-sm font-mono text-primary hover:underline">
                Browse marketplace
              </button>
            </Link>
          </div>
        )}

        {!isError && data && data.trades.length > 0 && (
          <div className="space-y-2">
            {data.trades.map((trade) => (
              <Link key={trade.id} href={`/trades/${trade.id}`}>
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
                          Trade #{trade.id}
                        </p>
                        <p className="text-xs text-muted-foreground font-mono">
                          Item #{trade.itemId}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-6 shrink-0">
                      <div className="text-right hidden sm:block">
                        <p className="font-mono text-sm font-bold text-primary">
                          ${trade.totalPrice.toFixed(2)}
                        </p>
                        <p className="text-xs text-muted-foreground font-mono">
                          +${trade.liquidityFee.toFixed(2)} +${trade.spread.toFixed(2)}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-mono px-2 py-1 rounded border ${
                          STATUS_COLORS[trade.status] ??
                          "text-muted-foreground bg-muted/10 border-border"
                        }`}
                      >
                        {trade.status.replace("_", " ")}
                      </span>
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </Layout>
  );
}
