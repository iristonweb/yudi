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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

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

  const primaryNavLinks = [
    { href: "/", label: "Marketplace" },
    { href: "/trades", label: "Trades" },
    { href: "/cabinet", label: "Cabinet" },
    { href: "/seller", label: "Seller" },
    { href: "/wallet", label: "Wallet" },
  ];
  const operationsNavLinks = [
    { href: "/withdrawals", label: "Withdrawals" },
    { href: "/pricing", label: "Pricing" },
    { href: "/notifications", label: "Notifications" },
    { href: "/support", label: "Support" },
    { href: "/legal", label: "Legal" },
  ];
  const mobileNavLinks = [...primaryNavLinks, ...operationsNavLinks];

  const isRouteActive = (href: string): boolean => {
    if (href === "/") return location === "/";
    return location === href || location.startsWith(`${href}/`);
  };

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
    <div className="kinetic-shell min-h-screen bg-background text-foreground flex flex-col relative">
      <div className="pointer-events-none absolute inset-0 opacity-50 bg-[radial-gradient(circle_at_17%_8%,rgba(76,155,255,0.2),transparent_28%),radial-gradient(circle_at_88%_9%,rgba(255,186,70,0.15),transparent_24%)]" />
      <header className="border-b border-primary/20 bg-background/88 backdrop-blur sticky top-0 z-50 scanline-overlay">
        {hasAuthServiceIssue && (
          <div className="border-b border-destructive/35 bg-destructive/15 px-4 py-2 text-center text-xs text-destructive font-mono">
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
                    <p className="px-3 pb-1 text-[11px] uppercase tracking-wider font-mono text-muted-foreground">
                      Navigation
                    </p>
                    {mobileNavLinks.map(({ href, label }) => (
                      <Link
                        key={href}
                        href={href}
                        onClick={() => setMobileNavOpen(false)}
                        className={`block px-3 py-2 rounded text-sm font-mono transition-colors ${
                          isRouteActive(href)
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
                  <span className="w-2.5 h-2.5 rounded-full bg-primary status-pulse" />
                  YUDI
                  <span className="text-primary">ARENA</span>
                </span>
              </Link>
            </div>
            <nav className="hidden md:flex items-center gap-1 bg-card/30 rounded-xl border border-border/70 p-1">
              {primaryNavLinks.map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  className={`px-3 py-1.5 rounded-md text-sm font-mono transition-all ${
                    isRouteActive(href)
                      ? "bg-primary/20 text-primary hud-outline"
                      : "text-muted-foreground hover:text-foreground hover:bg-background/70"
                  }`}
                >
                  {label}
                </Link>
              ))}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className={`px-3 py-1.5 rounded-md text-sm font-mono transition-all ${
                      operationsNavLinks.some((link) => isRouteActive(link.href))
                        ? "bg-primary/20 text-primary hud-outline"
                        : "text-muted-foreground hover:text-foreground hover:bg-background/70"
                    }`}
                  >
                    More
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-44">
                  <DropdownMenuLabel className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                    Operations
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {operationsNavLinks.map(({ href, label }) => (
                    <DropdownMenuItem key={href} asChild>
                      <Link href={href} className="cursor-pointer">
                        {label}
                      </Link>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden lg:flex items-center gap-2 text-[11px] font-mono text-muted-foreground uppercase tracking-wider">
              <span className="px-2 py-1 rounded border border-primary/30 text-primary bg-primary/10">
                Live
              </span>
              <span className="px-2 py-1 rounded border border-border bg-card/50">CS2</span>
            </div>
            {user ? (
              <div className="flex items-center gap-3">
                <Link href="/profile">
                  <div className="flex items-center gap-2 text-sm font-mono hover:text-primary transition-colors cursor-pointer rounded-md px-2 py-1 border border-border/60 hover:border-primary/30 bg-card/40">
                    {user.avatarUrl && (
                      <img
                        src={user.avatarUrl}
                        alt={user.displayName}
                        className="w-6 h-6 rounded-full"
                      />
                    )}
                    <span className="hidden sm:block">{user.displayName}</span>
                    {!hasAuthServiceIssue && (
                      <span className="text-xs bg-primary/20 text-primary px-1.5 py-0.5 rounded font-mono">
                        {user.trustScore}
                      </span>
                    )}
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={logout.isPending}
                  className="text-xs font-mono text-muted-foreground hover:text-destructive transition-colors border border-border/60 rounded px-2 py-1 hover:border-destructive/40"
                >
                  {logout.isPending ? "Logging out..." : "Logout"}
                </button>
              </div>
            ) : (
              <Link href="/auth">
                <button
                  type="button"
                  className="text-sm font-mono bg-primary text-primary-foreground px-3 py-1.5 rounded-md cta-glow"
                >
                  Connect Steam
                </button>
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 container mx-auto px-4 py-8 relative z-10 reveal-rise">{children}</main>

      <footer className="border-t border-primary/20 py-5 text-center bg-background/80 backdrop-blur scanline-overlay">
        <p className="text-xs font-mono text-muted-foreground">
          YUDI ARENA // High-velocity CS2 Skin Trading Interface
        </p>
        <div className="mt-2 flex justify-center gap-4 text-xs font-mono text-muted-foreground">
          <Link href="/legal">Privacy & Terms</Link>
          <Link href="/support">Support</Link>
        </div>
      </footer>
    </div>
  );
}
