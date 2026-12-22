import {
  ApiError,
  getGetMeQueryKey,
  useGetMe,
  useUpdateUser,
} from "@workspace/api-client-react";
import Layout from "@/components/layout";
import { useI18n } from "@/lib/i18n";
import { hasStoredAuthToken } from "@/lib/auth";
import { useState, useEffect } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { apiFetch } from "@/lib/http";

const KYC_COLORS: Record<string, string> = {
  none: "text-muted-foreground bg-muted/20 border-border",
  pending: "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
  verified: "text-emerald-400 bg-emerald-400/10 border-emerald-400/20",
  rejected: "text-red-500 bg-red-500/10 border-red-500/20",
};

export default function Profile() {
  const { t } = useI18n();
  const { data: user, isLoading, isError, error, refetch } = useGetMe({
    query: {
      queryKey: getGetMeQueryKey(),
      enabled: hasStoredAuthToken(),
      retry: false,
    },
  });
  const updateMutation = useUpdateUser();
  const [tradeUrl, setTradeUrl] = useState("");
  const [email, setEmail] = useState("");
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [emailCode, setEmailCode] = useState("");
  const [authMessage, setAuthMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setTradeUrl(user.tradeUrl ?? "");
    setEmail(user.email ?? "");
  }, [user]);

  const hasServiceIssue = isError && error instanceof ApiError && error.status >= 500;

  if (isLoading) {
    return (
      <Layout>
        <div className="max-w-xl mx-auto space-y-4">
          <div className="h-32 bg-card border border-border rounded animate-pulse" />
        </div>
      </Layout>
    );
  }

  if (!user) {
    return (
      <Layout>
        <div className="max-w-xl mx-auto text-center py-16">
          {hasServiceIssue ? (
            <>
              <p className="font-mono text-muted-foreground">
                Profile service is temporarily unavailable. Please try again in a few
                minutes.
              </p>
              <button
                type="button"
                onClick={() => {
                  void refetch();
                }}
                className="mt-4 text-sm font-mono text-primary hover:underline"
              >
                Retry
              </button>
            </>
          ) : (
            <>
              <p className="font-mono text-muted-foreground">
                You need to sign in to view your profile.
              </p>
              <Link href="/auth">
                <button className="mt-4 text-sm font-mono text-primary hover:underline">
                  Sign in
                </button>
              </Link>
            </>
          )}
        </div>
      </Layout>
    );
  }

  const trustColor =
    user.trustScore >= 80
      ? "text-emerald-400"
      : user.trustScore >= 50
      ? "text-yellow-400"
      : "text-red-400";

  const handleSave = () => {
    setSaveError(null);
    updateMutation.mutate(
      {
        userId: user.id,
        data: {
          ...(tradeUrl ? { tradeUrl } : {}),
          ...(email ? { email } : {}),
        },
      },
      {
        onSuccess: () => {
          setSaved(true);
          refetch();
          setTimeout(() => setSaved(false), 2000);
        },
        onError: (err) => {
          if (
            err instanceof ApiError &&
            err.data &&
            typeof err.data === "object" &&
            typeof (err.data as Record<string, unknown>).error === "string"
          ) {
            setSaveError(String((err.data as Record<string, unknown>).error));
            return;
          }
          setSaveError("Could not save profile changes.");
        },
      }
    );
  };

  const requestEmailVerification = async () => {
    try {
      if (!email) {
        setSaveError("Set email first.");
        return;
      }
      await apiFetch("/v1/auth/email/request-verification", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setAuthMessage("Verification code sent to your email notifications.");
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not send email code");
    }
  };

  const verifyEmailCode = async () => {
    try {
      await apiFetch("/v1/auth/email/verify", {
        method: "POST",
        body: JSON.stringify({ email, code: emailCode }),
      });
      setAuthMessage("Email verified.");
      setEmailCode("");
      void refetch();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Verification failed");
    }
  };

  const toggle2fa = async () => {
    try {
      await apiFetch("/v1/auth/2fa/challenge", {
        method: "POST",
        body: JSON.stringify({ enabled: !user.twoFactorEnabled }),
      });
      setAuthMessage(
        !user.twoFactorEnabled ? "2FA enabled." : "2FA disabled.",
      );
      void refetch();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not toggle 2FA");
    }
  };

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-6">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="hud-panel p-5"
        >
          <h1 className="text-2xl font-bold tracking-tight">{t("Operator Profile")}</h1>
        </motion.div>

        <div className="market-panel p-6 space-y-5 scanline-overlay">
          <div className="flex items-center gap-4">
            {user.avatarUrl && (
              <img
                src={user.avatarUrl}
                alt={user.displayName}
                className="w-16 h-16 rounded-full border border-border"
              />
            )}
            <div>
              <h2 className="font-bold text-lg">{user.displayName}</h2>
              <p className="text-xs font-mono text-muted-foreground">
                {user.steamId}
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="bg-background/50 rounded-lg border border-border p-3">
              <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                Trust Score
              </p>
              <p className={`text-2xl font-bold font-mono mt-1 ${trustColor}`}>
                {user.trustScore}
                <span className="text-sm text-muted-foreground">/100</span>
              </p>
              <div className="mt-2 h-1 bg-border rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    user.trustScore >= 80
                      ? "bg-emerald-400"
                      : user.trustScore >= 50
                      ? "bg-yellow-400"
                      : "bg-red-400"
                  }`}
                  style={{ width: `${user.trustScore}%` }}
                />
              </div>
            </div>

            <div className="bg-background/50 rounded-lg border border-border p-3">
              <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                KYC Status
              </p>
              <span
                className={`mt-2 inline-block text-xs font-mono px-2 py-1 rounded border ${
                  KYC_COLORS[user.kycStatus] ??
                  "text-muted-foreground bg-muted/10 border-border"
                }`}
              >
                {user.kycStatus}
              </span>
            </div>
          </div>

          <div className="border-t border-border/80 pt-4 space-y-3">
            <h3 className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
              Settings
            </h3>
            <div>
              <label className="text-xs font-mono text-muted-foreground">
                Steam Trade URL
              </label>
              <input
                type="text"
                value={tradeUrl}
                onChange={(e) => setTradeUrl(e.target.value)}
                placeholder="https://steamcommunity.com/tradeoffer/..."
                className="w-full mt-1 bg-background border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary"
                data-testid="trade-url-input"
              />
            </div>
            <div>
              <label className="text-xs font-mono text-muted-foreground">
                Email (optional)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full mt-1 bg-background border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary"
                data-testid="email-input"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void requestEmailVerification()}
                  className="text-xs border border-primary/40 rounded px-2 py-1"
                >
                  Send verification code
                </button>
                <input
                  type="text"
                  value={emailCode}
                  onChange={(e) => setEmailCode(e.target.value)}
                  placeholder="6-digit code"
                  className="bg-background border border-border rounded-md px-2 py-1 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => void verifyEmailCode()}
                  className="text-xs border border-primary/40 rounded px-2 py-1"
                >
                  Verify email
                </button>
              </div>
              <p className="text-[11px] font-mono text-muted-foreground mt-1">
                Email status: {user.emailVerified ? "verified" : "not verified"}
              </p>
            </div>
            <div className="rounded border border-border p-3 bg-background/40">
              <p className="text-xs font-mono text-muted-foreground mb-2">
                Two-factor authentication (critical actions)
              </p>
              <button
                type="button"
                onClick={() => void toggle2fa()}
                className="text-xs border border-primary/40 rounded px-3 py-1"
              >
                {user.twoFactorEnabled ? "Disable 2FA" : "Enable 2FA"}
              </button>
            </div>
            <button
              onClick={handleSave}
              disabled={updateMutation.isPending}
              className="w-full bg-primary text-primary-foreground py-2 rounded-md font-mono text-sm cta-glow disabled:opacity-50"
              data-testid="save-profile-btn"
            >
              {saved ? "Saved!" : updateMutation.isPending ? "Saving..." : "Save Changes"}
            </button>
            {saveError && (
              <p className="text-xs font-mono text-destructive">{saveError}</p>
            )}
            {authMessage && (
              <p className="text-xs font-mono text-emerald-400">{authMessage}</p>
            )}
          </div>

          <div className="border-t border-border pt-4 text-xs font-mono text-muted-foreground space-y-1">
            <p>Member since: {new Date(user.createdAt).toLocaleDateString()}</p>
            <p>Account active: {user.isActive ? "Yes" : "No"}</p>
          </div>
        </div>
      </div>
    </Layout>
  );
}
