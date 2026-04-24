import { useEffect, useState } from "react";
import Layout from "@/components/layout";
import { apiFetch } from "@/lib/http";

type Me = {
  id: number;
  displayName: string;
  steamId: string;
  avatarUrl?: string;
  kycStatus: string;
  email?: string;
};

type Trade = {
  id: number;
  status: string;
  tradeType: string;
  totalPrice: number;
  createdAt: string;
};

type LedgerEntry = {
  id: number;
  kind: string;
  direction: string;
  amount: number;
  createdAt: string;
};

export default function CabinetPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [profile, tradePayload, walletPayload] = await Promise.all([
          apiFetch<Me>("/v1/auth/me"),
          apiFetch<{ trades: Trade[] }>("/v1/trading/trades?limit=10"),
          apiFetch<{ entries: LedgerEntry[] }>("/v1/wallet/ledger?limit=10"),
        ]);
        setMe(profile);
        setTrades(tradePayload.trades);
        setLedger(walletPayload.entries);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load cabinet");
      }
    })();
  }, []);

  return (
    <Layout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="hud-panel p-5">
          <h1 className="text-2xl font-bold tracking-tight">User Cabinet</h1>
          <p className="text-xs font-mono text-muted-foreground mt-2">
            Profile, trade history, and wallet operations in one place.
          </p>
        </div>
        {error && (
          <div className="border border-destructive/30 bg-destructive/10 rounded p-3 text-sm">
            {error}
          </div>
        )}
        {me && (
          <div className="market-panel p-4 flex items-center gap-4">
            {me.avatarUrl && <img src={me.avatarUrl} alt={me.displayName} className="w-14 h-14 rounded-full" />}
            <div>
              <p className="font-semibold">{me.displayName}</p>
              <p className="text-xs font-mono text-muted-foreground">{me.steamId}</p>
              <p className="text-xs font-mono text-muted-foreground">KYC: {me.kycStatus}</p>
            </div>
          </div>
        )}
        <div className="grid md:grid-cols-2 gap-4">
          <div className="market-panel p-4">
            <h2 className="font-semibold mb-3">Recent trades</h2>
            <div className="space-y-2">
              {trades.map((trade) => (
                <div key={trade.id} className="border border-border/70 rounded p-3 text-xs font-mono">
                  <p>#{trade.id} · {trade.tradeType}</p>
                  <p className="text-muted-foreground">{trade.status}</p>
                  <p>${trade.totalPrice.toFixed(2)}</p>
                </div>
              ))}
              {trades.length === 0 && (
                <p className="text-xs font-mono text-muted-foreground">No trades yet.</p>
              )}
            </div>
          </div>
          <div className="market-panel p-4">
            <h2 className="font-semibold mb-3">Recent ledger entries</h2>
            <div className="space-y-2">
              {ledger.map((entry) => (
                <div key={entry.id} className="border border-border/70 rounded p-3 text-xs font-mono">
                  <p>{entry.kind} · {entry.direction}</p>
                  <p>${entry.amount.toFixed(2)}</p>
                </div>
              ))}
              {ledger.length === 0 && (
                <p className="text-xs font-mono text-muted-foreground">No ledger entries yet.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
