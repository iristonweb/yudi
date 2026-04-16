import { useState } from "react";
import { useCalculatePrice, useGetPriceAuditLogs, getGetPriceAuditLogsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import Layout from "@/components/layout";

export default function Pricing() {
  const queryClient = useQueryClient();
  const [marketHashName, setMarketHashName] = useState("AK-47 | Redline (Field-Tested)");
  const [tradeType, setTradeType] = useState<"bot" | "p2p">("bot");
  const [basePrice, setBasePrice] = useState("25.00");
  const [result, setResult] = useState<{
    marketBasePrice: number;
    liquidityFee: number;
    liquidityFeePercent: number;
    spread: number;
    spreadPercent: number;
    finalPrice: number;
    priceSource: string;
    calculatedAt: string;
  } | null>(null);

  const calculateMutation = useCalculatePrice();
  const { data: auditLogs } = useGetPriceAuditLogs({ limit: 10, offset: 0 });

  const handleCalculate = () => {
    calculateMutation.mutate(
      {
        data: {
          marketHashName,
          tradeType,
          marketBasePrice: parseFloat(basePrice) || undefined,
        },
      },
      {
        onSuccess: (data) => {
          setResult(data);
          queryClient.invalidateQueries({
            queryKey: getGetPriceAuditLogsQueryKey(),
          });
        },
      }
    );
  };

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-8">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Transparent Pricing</h1>
          <p className="text-sm text-muted-foreground font-mono mt-1">
            Every price calculated by a deterministic formula — no hidden fees
          </p>
        </div>

        {/* Formula explanation */}
        <div className="bg-card border border-border rounded-lg p-5 space-y-3">
          <h2 className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
            Pricing Formula
          </h2>
          <div className="font-mono text-sm">
            <span className="text-foreground">final_price</span>
            <span className="text-muted-foreground"> = </span>
            <span className="text-blue-400">market_base</span>
            <span className="text-muted-foreground"> + </span>
            <span className="text-yellow-400">liquidity_fee</span>
            <span className="text-muted-foreground"> + </span>
            <span className="text-orange-400">spread</span>
          </div>
          <div className="grid grid-cols-2 gap-4 mt-4 text-xs font-mono">
            <div className="bg-background/50 rounded border border-border p-3 space-y-1">
              <p className="text-primary font-bold">Bot Trade</p>
              <p className="text-muted-foreground">Liquidity fee: 3%</p>
              <p className="text-muted-foreground">Spread: 5%</p>
              <p className="text-foreground">Total markup: ~8%</p>
              <p className="text-muted-foreground mt-2">Instant execution</p>
            </div>
            <div className="bg-background/50 rounded border border-border p-3 space-y-1">
              <p className="text-accent-foreground font-bold">P2P Trade</p>
              <p className="text-muted-foreground">Liquidity fee: 1%</p>
              <p className="text-muted-foreground">Spread: 2%</p>
              <p className="text-foreground">Total markup: ~3%</p>
              <p className="text-muted-foreground mt-2">Up to 60 min wait</p>
            </div>
          </div>
        </div>

        {/* Calculator */}
        <div className="bg-card border border-border rounded-lg p-5 space-y-4">
          <h2 className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
            Price Calculator
          </h2>

          <div className="space-y-3">
            <div>
              <label className="text-xs font-mono text-muted-foreground">Item Name</label>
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
                <label className="text-xs font-mono text-muted-foreground">Base Price ($)</label>
                <input
                  type="number"
                  value={basePrice}
                  onChange={(e) => setBasePrice(e.target.value)}
                  className="w-full mt-1 bg-background border border-border rounded px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary"
                  data-testid="price-base-price"
                />
              </div>
              <div>
                <label className="text-xs font-mono text-muted-foreground">Trade Type</label>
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

            <button
              onClick={handleCalculate}
              disabled={calculateMutation.isPending}
              className="w-full bg-primary text-primary-foreground py-2 rounded font-mono text-sm hover:opacity-90 transition-opacity disabled:opacity-50"
              data-testid="calculate-price-btn"
            >
              {calculateMutation.isPending ? "Calculating..." : "Calculate Price"}
            </button>
          </div>

          {result && (
            <div className="bg-background/50 rounded border border-border p-4 space-y-2 font-mono text-sm mt-2">
              <div className="flex justify-between text-muted-foreground">
                <span>Market base</span>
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
                <span>Final price</span>
                <span className="text-primary text-lg">${result.finalPrice.toFixed(2)}</span>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Source: {result.priceSource} · {new Date(result.calculatedAt).toLocaleTimeString()}
              </p>
            </div>
          )}
        </div>

        {/* Audit log */}
        {auditLogs && auditLogs.logs.length > 0 && (
          <div className="bg-card border border-border rounded-lg p-5 space-y-4">
            <h2 className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
              Recent Audit Log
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
                      {log.tradeType.toUpperCase()} ·{" "}
                      {new Date(log.calculatedAt).toLocaleString()}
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
