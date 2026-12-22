import { useEffect, useState } from "react";
import Layout from "@/components/layout";
import { useI18n } from "@/lib/i18n";
import { apiFetch } from "@/lib/http";

/**
 * Simulated deposit rails are hidden in production builds unless explicitly
 * enabled via VITE_ENABLE_MOCK_DEPOSITS=true (must mirror the API-side
 * ENABLE_MOCK_DEPOSITS flag). The backend rejects these endpoints in
 * production anyway — this keeps the UI honest instead of showing dead buttons.
 */
const depositsEnabled =
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_MOCK_DEPOSITS === "true";

type BalanceResponse = {
  accountId: number;
  currency: string;
  availableBalance: number;
  holdBalance: number;
};

type LedgerResponse = {
  entries: Array<{
    id: number;
    direction: string;
    kind: string;
    amount: number;
    referenceId: string;
    createdAt: string;
  }>;
};

export default function WalletPage() {
  const { t } = useI18n();
  const [balance, setBalance] = useState<BalanceResponse | null>(null);
  const [ledger, setLedger] = useState<LedgerResponse["entries"]>([]);
  const [depositAmount, setDepositAmount] = useState("100");
  const [depositMethod, setDepositMethod] = useState("card");
  const [payoutAmount, setPayoutAmount] = useState("50");
  const [payoutMethod, setPayoutMethod] = useState("card");
  const [destination, setDestination] = useState("****1234");
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadWallet = async () => {
    setLoading(true);
    setError(null);
    try {
      const [b, l] = await Promise.all([
        apiFetch<BalanceResponse>("/v1/wallet/balance"),
        apiFetch<LedgerResponse>("/v1/wallet/ledger"),
      ]);
      setBalance(b);
      setLedger(l.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load wallet");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadWallet();
  }, []);

  const runMockDeposit = async () => {
    setError(null);
    try {
      await apiFetch("/v1/wallet/deposit/mock", {
        method: "POST",
        body: JSON.stringify({ amount: Number(depositAmount) }),
      });
      await loadWallet();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Deposit failed");
    }
  };

  const createRealisticDeposit = async () => {
    setError(null);
    try {
      const intent = await apiFetch<{ intentId: string }>("/v1/wallet/deposit/intent", {
        method: "POST",
        body: JSON.stringify({
          amount: Number(depositAmount),
          method: depositMethod,
        }),
      });
      await apiFetch("/v1/wallet/deposit/confirm", {
        method: "POST",
        body: JSON.stringify({
          intentId: intent.intentId,
          providerReference: `manual-confirm-${Date.now()}`,
        }),
      });
      await loadWallet();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Deposit failed");
    }
  };

  const requestPayout = async () => {
    setError(null);
    try {
      await apiFetch("/v1/payouts", {
        method: "POST",
        body: JSON.stringify({
          method: payoutMethod,
          amount: Number(payoutAmount),
          destinationMasked: destination,
          twoFactorCode,
        }),
      });
      await loadWallet();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payout failed");
    }
  };

  return (
    <Layout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="hud-panel p-5">
          <h1 className="text-2xl font-bold tracking-tight">{t("Wallet & Payouts")}</h1>
          <p className="text-xs font-mono text-muted-foreground mt-2">
            Ledger-backed balance, mock deposits, and payout requests.
          </p>
        </div>

        {error && (
          <div className="border border-destructive/40 bg-destructive/10 rounded p-3 text-sm">
            {error}
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-4">
          <div className="market-panel p-4">
            <p className="text-xs font-mono text-muted-foreground uppercase">{t("Available")}</p>
            <p className="text-3xl font-bold mt-1">
              {loading ? "..." : `$${balance?.availableBalance.toFixed(2) ?? "0.00"}`}
            </p>
          </div>
          <div className="market-panel p-4">
            <p className="text-xs font-mono text-muted-foreground uppercase">{t("On Hold")}</p>
            <p className="text-3xl font-bold mt-1">
              {loading ? "..." : `$${balance?.holdBalance.toFixed(2) ?? "0.00"}`}
            </p>
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <div className="market-panel p-4 space-y-3">
            <h2 className="font-semibold">{t("Deposit (card/paypal/crypto)")}</h2>
            {depositsEnabled ? (
              <>
                <input
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(e.target.value)}
                  className="w-full bg-background border border-border rounded px-3 py-2 text-sm"
                />
                <select
                  value={depositMethod}
                  onChange={(e) => setDepositMethod(e.target.value)}
                  className="w-full bg-background border border-border rounded px-3 py-2 text-sm"
                >
                  <option value="card">{t("card")}</option>
                  <option value="paypal">{t("paypal")}</option>
                  <option value="crypto">{t("crypto")}</option>
                </select>
                <button
                  className="w-full bg-primary text-primary-foreground rounded py-2"
                  onClick={createRealisticDeposit}
                >
                  Create Deposit
                </button>
                <button className="w-full border border-border rounded py-2" onClick={runMockDeposit}>
                  Add Mock Funds
                </button>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Deposits are paused while the payment provider integration is in
                progress. Balance will be available once card/crypto deposits go live.
              </p>
            )}
          </div>
          <div className="market-panel p-4 space-y-3">
            <h2 className="font-semibold">{t("Request Payout")}</h2>
            <input
              value={payoutAmount}
              onChange={(e) => setPayoutAmount(e.target.value)}
              className="w-full bg-background border border-border rounded px-3 py-2 text-sm"
              placeholder={t("Amount")}
            />
            <select
              value={payoutMethod}
              onChange={(e) => setPayoutMethod(e.target.value)}
              className="w-full bg-background border border-border rounded px-3 py-2 text-sm"
            >
              <option value="card">{t("card")}</option>
              <option value="crypto">{t("crypto")}</option>
            </select>
            <input
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              className="w-full bg-background border border-border rounded px-3 py-2 text-sm"
              placeholder={t("Destination")}
            />
            <input
              value={twoFactorCode}
              onChange={(e) => setTwoFactorCode(e.target.value)}
              className="w-full bg-background border border-border rounded px-3 py-2 text-sm"
              placeholder={t("2FA code (if enabled)")}
            />
            <button className="w-full bg-primary text-primary-foreground rounded py-2" onClick={requestPayout}>
              Create Payout
            </button>
          </div>
        </div>

        <div className="market-panel p-4">
          <h2 className="font-semibold mb-3">{t("Ledger History")}</h2>
          <div className="space-y-2">
            {ledger.slice(0, 15).map((entry) => (
              <div key={entry.id} className="flex justify-between text-xs font-mono border-b border-border/50 pb-2">
                <span>
                  {entry.kind} / {entry.direction}
                </span>
                <span>${entry.amount.toFixed(2)}</span>
              </div>
            ))}
            {ledger.length === 0 && <p className="text-xs text-muted-foreground">{t("No entries yet.")}</p>}
          </div>
        </div>
      </div>
    </Layout>
  );
}
