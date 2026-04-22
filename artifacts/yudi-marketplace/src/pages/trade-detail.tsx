import { useParams } from "wouter";
import { useGetTradeById } from "@workspace/api-client-react";
import Layout from "@/components/layout";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { QueryErrorState } from "@/components/query-state";

const HAPPY_PATH = [
  "pending",
  "offer_sent",
  "accepted",
  "completed",
] as const;

const NEGATIVE_STATUSES = [
  "declined",
  "cancelled",
  "failed",
  "expired",
] as const;

function isNegativeStatus(status: string): boolean {
  return (NEGATIVE_STATUSES as readonly string[]).includes(status);
}

export default function TradeDetail() {
  const params = useParams<{ tradeId: string }>();
  const tradeId = parseInt(params.tradeId ?? "0", 10);
  const { data: trade, isLoading, error } = useGetTradeById(tradeId);

  if (isLoading) {
    return (
      <Layout>
        <div className="max-w-2xl mx-auto space-y-4">
          <div className="h-8 w-48 bg-card border border-border rounded animate-pulse" />
          <div className="h-64 bg-card border border-border rounded animate-pulse" />
        </div>
      </Layout>
    );
  }

  if (error) {
    return (
      <Layout>
        <div className="max-w-2xl mx-auto py-16">
          <QueryErrorState error={error} />
          <div className="text-center mt-4">
            <Link href="/trades">
              <button
                type="button"
                className="text-sm font-mono text-primary hover:underline"
              >
                Back to trades
              </button>
            </Link>
          </div>
        </div>
      </Layout>
    );
  }

  if (!trade) {
    return (
      <Layout>
        <div className="max-w-2xl mx-auto text-center py-16">
          <p className="text-muted-foreground font-mono">Trade not found.</p>
          <Link href="/trades">
            <button
              type="button"
              className="mt-4 text-sm font-mono text-primary hover:underline"
            >
              Back to trades
            </button>
          </Link>
        </div>
      </Layout>
    );
  }

  const negative = isNegativeStatus(trade.status);
  const stepIdx = HAPPY_PATH.indexOf(
    trade.status as (typeof HAPPY_PATH)[number],
  );
  const currentStep =
    negative ? -1 : stepIdx >= 0 ? stepIdx : 0;

  return (
    <Layout>
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex items-center gap-3">
          <Link href="/trades">
            <button
              type="button"
              className="text-xs font-mono text-muted-foreground hover:text-foreground transition-colors"
            >
              Trades
            </button>
          </Link>
          <span className="text-muted-foreground">/</span>
          <span className="text-xs font-mono">#{trade.id}</span>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="hud-panel p-6 space-y-6 scanline-overlay"
        >
          <div className="flex items-start justify-between">
            <div>
              <h1 className="text-xl font-bold">Trade #{trade.id}</h1>
              <p className="text-sm text-muted-foreground font-mono mt-1">
                Item #{trade.itemId}
              </p>
            </div>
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

          <div className="space-y-2">
            <h2 className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
              Status
            </h2>
            {negative ? (
              <div className="rounded border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm font-mono text-destructive">
                Сделка не завершена успешно:{" "}
                <span className="font-bold">{trade.status.replace("_", " ")}</span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-y-2 gap-x-1">
                {HAPPY_PATH.map((step, i) => (
                  <div key={step} className="flex items-center gap-2">
                    <div
                      className={`w-2 h-2 rounded-full ${
                        i <= currentStep ? "bg-primary" : "bg-border"
                      }`}
                    />
                    <span
                      className={`text-xs font-mono ${
                        i === currentStep
                          ? "text-primary"
                          : i < currentStep
                            ? "text-muted-foreground"
                            : "text-muted-foreground/50"
                      }`}
                    >
                      {step.replace("_", " ")}
                    </span>
                    {i < HAPPY_PATH.length - 1 && (
                      <div
                        className={`h-px w-4 sm:w-6 shrink-0 ${
                          i < currentStep ? "bg-primary" : "bg-border"
                        }`}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
            {!negative && (
              <p className="text-xs font-mono text-muted-foreground">
                Текущий статус:{" "}
                <span className="text-foreground">{trade.status.replace("_", " ")}</span>
              </p>
            )}
          </div>

          <div className="space-y-2">
            <h2 className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
              Price Breakdown
            </h2>
            <div className="bg-background/50 rounded border border-border p-4 space-y-2 font-mono text-sm">
              <div className="flex justify-between text-muted-foreground">
                <span>Base price</span>
                <span>${trade.basePrice.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Liquidity fee</span>
                <span>+${trade.liquidityFee.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Spread</span>
                <span>+${trade.spread.toFixed(2)}</span>
              </div>
              <div className="border-t border-border pt-2 flex justify-between font-bold text-foreground">
                <span>Total</span>
                <span className="text-primary gradient-text">${trade.totalPrice.toFixed(2)}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-sm font-mono">
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">
                Buyer ID
              </p>
              <p>#{trade.buyerId}</p>
            </div>
            {trade.sellerId != null && (
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">
                  Seller ID
                </p>
                <p>#{trade.sellerId}</p>
              </div>
            )}
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">
                Created
              </p>
              <p>{new Date(trade.createdAt).toLocaleString()}</p>
            </div>
            {trade.expiresAt && (
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">
                  Expires
                </p>
                <p>{new Date(trade.expiresAt).toLocaleString()}</p>
              </div>
            )}
            {trade.steamTradeOfferId && (
              <div className="col-span-2">
                <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">
                  Steam Trade Offer
                </p>
                <p className="break-all text-xs">{trade.steamTradeOfferId}</p>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </Layout>
  );
}
