import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { motion } from "framer-motion";
import {
  ApiError,
  getGetMeQueryKey,
  useGetMe,
  useGetSteamAuthUrl,
} from "@workspace/api-client-react";
import Layout from "@/components/layout";

export default function Auth() {
  const [, setLocation] = useLocation();
  const { data: steamAuthData, isError: steamUrlError, error: steamUrlFailure } =
    useGetSteamAuthUrl();
  const { data: me } = useGetMe({
    query: {
      queryKey: getGetMeQueryKey(),
      retry: false,
    },
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    const authError = params.get("error");
    if (authError) {
      const messages: Record<string, string> = {
        DB_NOT_CONFIGURED:
          "Sign-in service is temporarily unavailable. Please try again in a few minutes.",
        DATABASE_ERROR:
          "Sign-in is temporarily unavailable due to a server database issue. Please try again shortly.",
        CALLBACK_FAILED: "Login could not be completed. Please try again.",
        AUTH_FAILED: "Steam authentication failed. Please try again.",
        STEAM_VERIFY_FAILED:
          "Could not verify sign-in with Steam (network or timeout). Please try again.",
        STEAM_SIGNATURE_INVALID:
          "Steam rejected the login signature. Please retry — if it keeps failing, the API public URL or deployment protection is misconfigured (see docs/steam-auth-troubleshooting.md).",
      };
      setError(
        messages[authError] ?? "Steam authentication failed. Please try again.",
      );
      window.history.replaceState({}, "", window.location.pathname);
      return;
    }
    if (me) setLocation("/");
  }, [me, setLocation]);

  const handleSteamLogin = () => {
    if (steamAuthData?.url) {
      window.location.href = steamAuthData.url;
    }
  };

  return (
    <Layout>
      <div className="max-w-lg mx-auto mt-12">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          className="market-panel p-8 space-y-6 relative overflow-hidden scanline-overlay"
        >
          <div className="absolute inset-0 hero-overlay opacity-40 pointer-events-none" />
          <div className="text-center space-y-2">
            <h1 className="text-3xl font-bold tracking-tight">Enter Trade Arena</h1>
            <p className="text-sm text-muted-foreground font-mono">
              Connect your Steam account and unlock live inventory sync
            </p>
          </div>

          {error && (
            <div className="bg-destructive/10 border border-destructive/20 rounded p-3 text-sm text-destructive font-mono">
              {error}
            </div>
          )}

          {steamUrlError && !error && (
            <div className="bg-destructive/10 border border-destructive/20 rounded p-3 text-sm text-destructive font-mono">
              {steamUrlFailure instanceof ApiError &&
              steamUrlFailure.data &&
              typeof steamUrlFailure.data === "object" &&
              typeof (steamUrlFailure.data as Record<string, unknown>).error === "string"
                ? String((steamUrlFailure.data as Record<string, unknown>).error)
                : "Steam login service is temporarily unavailable."}
            </div>
          )}

          <div className="space-y-4">
            <button
              onClick={handleSteamLogin}
              disabled={!steamAuthData?.url}
              className="w-full flex items-center justify-center gap-3 bg-[#1b2838] hover:bg-[#2a3f5f] text-white border border-[#4c6b8a] px-4 py-3 rounded-md font-medium transition-colors disabled:opacity-50 shadow-[0_0_30px_rgba(27,40,56,0.5)] cta-glow"
              data-testid="steam-login-btn"
            >
              <svg className="w-6 h-6" viewBox="0 0 24 24" fill="currentColor">
                <path d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658c.545-.371 1.203-.59 1.912-.59.063 0 .125.004.188.006l2.861-4.142V8.91c0-2.495 2.028-4.524 4.524-4.524 2.494 0 4.524 2.029 4.524 4.524s-2.03 4.523-4.524 4.523h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.605 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303c0-1.662-1.353-3.015-3.015-3.015-1.665 0-3.015 1.353-3.015 3.015 0 1.665 1.35 3.015 3.015 3.015 1.662 0 3.015-1.35 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.253 0-2.265-1.014-2.265-2.265z" />
              </svg>
              Sign In with Steam
            </button>

            <p className="text-xs text-center text-muted-foreground font-mono">
              By signing in you agree to our trading terms and conditions
            </p>
            <p className="text-[11px] text-center text-muted-foreground/90 font-mono leading-relaxed">
              Steam controls extra verification prompts. If you are already signed in on
              steamcommunity.com, mobile app or Face ID confirmation may be skipped.
              Use a private window or sign out of Steam to test full challenge flow.
            </p>
          </div>

          <div className="border-t border-border/80 pt-4 space-y-2">
            <h3 className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
              Why Steam Auth?
            </h3>
            <ul className="text-xs font-mono text-muted-foreground space-y-1">
              <li>— Verified ownership of Steam inventory</li>
              <li>— No separate password to manage</li>
              <li>— Industry standard for CS2 trading</li>
            </ul>
          </div>
        </motion.div>
      </div>
    </Layout>
  );
}
