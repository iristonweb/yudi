import { useState } from "react";
import { Link, useLocation } from "wouter";
import { Menu } from "lucide-react";
import {
  ApiError,
  getGetMeQueryKey,
  useGetMe,
  useLogout,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { clearToken, hasStoredAuthToken } from "@/lib/auth";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";

interface LayoutProps {
  children: React.ReactNode;
}

export default function Layout({ children }: LayoutProps) {
  const [location] = useLocation();
  const queryClient = useQueryClient();
  const { data: user, error: meError, isError: isMeError } = useGetMe({
    query: {
      queryKey: getGetMeQueryKey(),
      enabled: hasStoredAuthToken(),
      retry: false,
    },
  });
  const hasAuthServiceIssue =
    isMeError && meError instanceof ApiError && meError.status >= 500;
  const logout = useLogout();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const navLinks = [
    { href: "/", label: "Marketplace" },
    { href: "/trades", label: "Trades" },
    { href: "/withdrawals", label: "Withdrawals" },
    { href: "/pricing", label: "Pricing" },
  ];

  const handleLogout = () => {
    logout.mutate(undefined, {
      onSettled: () => {
        clearToken();
        void queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
        window.location.href = "/";
      },
    });
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col relative">
      <div className="pointer-events-none absolute inset-0 opacity-40 bg-[radial-gradient(circle_at_20%_10%,rgba(72,146,255,0.14),transparent_35%),radial-gradient(circle_at_80%_20%,rgba(250,204,21,0.08),transparent_30%)]" />
      <header className="border-b border-border/80 bg-background/90 backdrop-blur sticky top-0 z-50">
        {hasAuthServiceIssue && (
          <div className="border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-center text-xs text-destructive font-mono">
            Auth service is temporarily unavailable. You may browse the marketplace,
            but profile actions can fail until the backend recovers.
          </div>
        )}
        <div className="container mx-auto px-4 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 md:gap-8">
            <div className="flex items-center gap-2">
              <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="md:hidden shrink-0"
                    aria-label="Open menu"
                  >
                    <Menu className="h-5 w-5" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-[240px] pt-10">
                  <nav className="flex flex-col gap-1">
                    {navLinks.map(({ href, label }) => (
                      <Link
                        key={href}
                        href={href}
                        onClick={() => setMobileNavOpen(false)}
                        className={`block px-3 py-2 rounded text-sm font-mono transition-colors ${
                          location === href
                            ? "bg-primary/10 text-primary"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {label}
                      </Link>
                    ))}
                  </nav>
                </SheetContent>
              </Sheet>
              <Link href="/">
                <span className="font-bold text-lg tracking-tight font-sans text-foreground inline-flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-primary shadow-[0_0_20px_hsl(var(--primary)/0.7)]" />
                  YUDI
                  <span className="text-primary">.</span>
                </span>
              </Link>
            </div>
            <nav className="hidden md:flex items-center gap-1">
              {navLinks.map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  className={`px-3 py-1.5 rounded text-sm font-mono transition-colors ${
                    location === href
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </Link>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {user ? (
              <div className="flex items-center gap-3">
                <Link href="/profile">
                  <div className="flex items-center gap-2 text-sm font-mono hover:text-primary transition-colors cursor-pointer rounded-md px-2 py-1 border border-transparent hover:border-primary/30">
                    {user.avatarUrl && (
                      <img
                        src={user.avatarUrl}
                        alt={user.displayName}
                        className="w-6 h-6 rounded-full"
                      />
                    )}
                    <span className="hidden sm:block">{user.displayName}</span>
                    <span className="text-xs bg-primary/20 text-primary px-1.5 py-0.5 rounded font-mono">
                      {user.trustScore}
                    </span>
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={logout.isPending}
                  className="text-xs font-mono text-muted-foreground hover:text-destructive transition-colors"
                >
                  {logout.isPending ? "Logging out..." : "Logout"}
                </button>
              </div>
            ) : (
              <Link href="/auth">
                <button
                  type="button"
                  className="text-sm font-mono bg-primary text-primary-foreground px-3 py-1.5 rounded-md hover:opacity-90 transition-opacity shadow-[0_0_24px_hsl(var(--primary)/0.35)]"
                >
                  Connect Steam
                </button>
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 container mx-auto px-4 py-8 relative z-10">{children}</main>

      <footer className="border-t border-border/80 py-5 text-center bg-background/80 backdrop-blur">
        <p className="text-xs font-mono text-muted-foreground">
          YUDI Marketplace — Transparent CS2 Skin Trading
        </p>
      </footer>
    </div>
  );
}
