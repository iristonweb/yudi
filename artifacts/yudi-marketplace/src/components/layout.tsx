import { useMemo } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowLeftRight,
  Banknote,
  Bell,
  Coins,
  Download,
  LayoutDashboard,
  LifeBuoy,
  LogIn,
  LogOut,
  PackageOpen,
  Scale,
  ShieldCheck,
  Store,
  Tags,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useI18n } from "@/lib/i18n";
import { LanguageSwitcher } from "@/components/language-switcher";
import {
  ApiError,
  getGetMeQueryKey,
  useGetMe,
  useLogout,
} from "@workspace/api-client-react";
import { clearToken, hasStoredAuthToken } from "@/lib/auth";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { PwaInstallPrompts } from "@/components/pwa-install";

interface LayoutProps {
  children: React.ReactNode;
}

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** "highlight" renders the amber vault-style CTA (inventory). */
  variant?: "highlight";
};

/** Nav sections with labels resolved through the active language. */
function buildNavSections(
  t: (s: string) => string,
): Array<{ label: string; items: NavItem[] }> {
  return [
    {
      label: t("Arena"),
      items: [
        { href: "/", label: t("Marketplace"), icon: Store },
        { href: "/trades", label: t("Trades"), icon: ArrowLeftRight },
      ],
    },
    {
      label: t("Personal"),
      items: [
        {
          href: "/inventory",
          label: t("Инвентарь"),
          icon: PackageOpen,
          variant: "highlight",
        },
        { href: "/cabinet", label: t("Cabinet"), icon: LayoutDashboard },
        { href: "/seller", label: t("Seller"), icon: Tags },
        { href: "/wallet", label: t("Wallet"), icon: Wallet },
        { href: "/withdrawals", label: t("Withdrawals"), icon: Banknote },
      ],
    },
    {
      label: t("Operations"),
      items: [
        { href: "/pricing", label: t("Pricing"), icon: Coins },
        { href: "/notifications", label: t("Notifications"), icon: Bell },
        { href: "/support", label: t("Support"), icon: LifeBuoy },
        { href: "/legal", label: t("Legal"), icon: Scale },
      ],
    },
  ];
}

type PageTitle = [prefix: string, title: string];

/** Longest-prefix wins; entries are checked in order, "/" is exact-match only. */
function buildPageTitles(t: (s: string) => string): PageTitle[] {
  return [
    ["/trades", t("Trades")],
    ["/items", t("Marketplace")],
    ["/inventory", t("Инвентарь")],
    ["/cabinet", t("Cabinet")],
    ["/seller", t("Seller Hub")],
    ["/wallet", t("Wallet")],
    ["/withdrawals", t("Withdrawals")],
    ["/pricing", t("Pricing")],
    ["/notifications", t("Notifications")],
    ["/support", t("Support")],
    ["/legal", t("Legal")],
    ["/profile", t("Profile")],
    ["/admin", t("Admin Console")],
    ["/auth", t("Sign In")],
    ["/", t("Marketplace")],
  ];
}

/** Shared visual treatment for sidebar nav buttons (active vs idle). */
const navButtonClass = (active: boolean): string =>
  active
    ? [
        "relative font-mono text-primary",
        "data-[active=true]:bg-primary/15",
        "data-[active=true]:text-primary",
        "data-[active=true]:font-semibold",
        "data-[active=true]:shadow-[0_0_18px_-6px] data-[active=true]:shadow-primary/80",
        "before:absolute before:left-0 before:top-1/2 before:h-4 before:w-0.5 before:-translate-y-1/2 before:rounded-full before:bg-primary before:shadow-[0_0_6px_1px] before:shadow-primary/80",
      ].join(" ")
    : "font-mono text-muted-foreground hover:text-foreground hover:bg-primary/10";

/**
 * Amber "vault" treatment for the highlighted inventory CTA — deliberately
 * stands out from the blue nav palette so the inventory is one glance away.
 */
const highlightButtonClass = (active: boolean): string =>
  active
    ? [
        "relative font-mono font-semibold text-amber-300",
        "bg-gradient-to-r from-amber-400/25 to-amber-400/5",
        "border border-amber-400/50 rounded-md",
        "shadow-[0_0_22px_-6px_rgba(251,191,36,0.65)]",
      ].join(" ")
    : [
        "relative font-mono text-amber-300/85",
        "bg-gradient-to-r from-amber-400/12 to-transparent",
        "border border-amber-400/25 rounded-md",
        "shadow-[0_0_14px_-7px_rgba(251,191,36,0.55)]",
        "hover:from-amber-400/22 hover:text-amber-200 hover:border-amber-400/45",
      ].join(" ");

export default function Layout({ children }: LayoutProps) {
  const [location] = useLocation();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const navSections = useMemo(() => buildNavSections(t), [t]);
  const pageTitles = useMemo(() => buildPageTitles(t), [t]);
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

  const isRouteActive = (href: string): boolean => {
    if (href === "/") return location === "/";
    return location === href || location.startsWith(`${href}/`);
  };

  const pageTitle = useMemo(() => {
    for (const [prefix, title] of pageTitles) {
      if (prefix === "/") {
        if (location === "/") return title;
        continue;
      }
      if (location === prefix || location.startsWith(`${prefix}/`)) {
        return title;
      }
    }
    return "YUDI ARENA";
  }, [location, pageTitles]);

  const handleLogout = () => {
    logout.mutate(undefined, {
      onSettled: () => {
        clearToken();
        void queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
        window.location.href = "/";
      },
    });
  };

  const requestInstall = () => {
    window.dispatchEvent(new CustomEvent("yudi:install-request"));
  };

  const renderNavItems = (items: NavItem[]) =>
    items.map(({ href, label, icon: Icon, variant }) => {
      const active = isRouteActive(href);
      const className =
        variant === "highlight" ? highlightButtonClass(active) : navButtonClass(active);
      return (
        <SidebarMenuItem key={href}>
          <SidebarMenuButton
            asChild
            isActive={active}
            tooltip={label}
            className={className}
          >
            <Link href={href}>
              <Icon />
              <span>{label}</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      );
    });

  return (
    <div className="kinetic-shell min-h-screen bg-background text-foreground relative">
      <div className="pointer-events-none fixed inset-0 z-0 opacity-50 bg-[radial-gradient(circle_at_17%_8%,rgba(76,155,255,0.2),transparent_28%),radial-gradient(circle_at_88%_9%,rgba(255,186,70,0.15),transparent_24%)]" />

      <SidebarProvider className="relative z-10 min-h-svh">
        {/* ============ Immersive left sidebar ============ */}
        <Sidebar collapsible="icon" className="yudi-sidebar">
          <SidebarHeader>
            <Link href="/" aria-label={t("YUDI ARENA home")}>
              <div className="flex items-center gap-2.5 px-2 py-2 transition-colors group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
                <span className="w-2.5 h-2.5 rounded-full bg-primary status-pulse shrink-0" />
                <span className="font-bold text-lg tracking-tight font-sans leading-none text-foreground whitespace-nowrap group-data-[collapsible=icon]:hidden">
                  YUDI <span className="text-primary">ARENA</span>
                </span>
              </div>
            </Link>
            <p className="px-2 pb-2 text-[10px] font-mono uppercase tracking-[0.24em] text-muted-foreground/70 group-data-[collapsible=icon]:hidden">
              CS2 Skin Trading Interface
            </p>
          </SidebarHeader>

          <SidebarContent className="px-1">
            {navSections.map((section) => (
              <SidebarGroup key={section.label} className="py-1">
                <SidebarGroupLabel className="text-[10px] font-mono uppercase tracking-[0.24em] text-primary/60">
                  {section.label}
                </SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>{renderNavItems(section.items)}</SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ))}

            {user?.isAdmin && (
              <SidebarGroup className="py-1">
                <SidebarGroupLabel className="text-[10px] font-mono uppercase tracking-[0.24em] text-primary/60">
                  {t("System")}
                </SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        asChild
                        isActive={isRouteActive("/admin")}
                        tooltip={t("Admin Console")}
                        className={navButtonClass(isRouteActive("/admin"))}
                      >
                        <Link href="/admin">
                          <ShieldCheck />
                          <span>{t("Admin Console")}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            )}

            {/* HUD status block, pinned to the bottom of the nav flow */}
            <div className="mt-auto mx-2 mb-2 flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-card/40 px-3 py-2 group-data-[collapsible=icon]:hidden">
              <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-1 rounded border border-primary/30 text-primary bg-primary/10">
                Live
              </span>
              <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-1 rounded border border-border bg-card/50 text-muted-foreground">
                CS2
              </span>
              <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-1 rounded border border-border bg-card/50 text-muted-foreground">
                P2P
              </span>
            </div>
          </SidebarContent>

          <SidebarFooter className="px-1 pb-3">
            <LanguageSwitcher />
            {user && (
              <>
                <Link
                  href="/profile"
                  className="block group-data-[collapsible=icon]:hidden"
                >
                  <div className="hud-panel px-3 py-2.5 flex items-center gap-3 hover:border-primary/40 transition-colors cursor-pointer">
                    {user.avatarUrl ? (
                      <img
                        src={user.avatarUrl}
                        alt={user.displayName}
                        className="w-8 h-8 rounded-full ring-1 ring-primary/40 shrink-0"
                      />
                    ) : (
                      <span className="w-8 h-8 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center text-xs font-mono text-primary shrink-0">
                        {(user.displayName ?? "??").slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-mono text-foreground truncate">
                        {user.displayName}
                      </p>
                      <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                        {t("trust score")}
                      </p>
                    </div>
                    {!hasAuthServiceIssue && (
                      <span className="text-xs font-mono bg-primary/20 text-primary px-1.5 py-0.5 rounded shrink-0">
                        {user.trustScore}
                      </span>
                    )}
                  </div>
                </Link>
                {/* Collapsed-state profile shortcut */}
                <SidebarMenu className="hidden group-data-[collapsible=icon]:flex">
                  <SidebarMenuItem>
                    <SidebarMenuButton asChild tooltip={user.displayName} className="text-muted-foreground">
                      <Link href="/profile">
                        {user.avatarUrl ? (
                          <img
                            src={user.avatarUrl}
                            alt={user.displayName}
                            className="w-4 h-4 rounded-full"
                          />
                        ) : (
                          <LayoutDashboard />
                        )}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </>
            )}

            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip={t("Установить приложение")}
                  onClick={requestInstall}
                  className="font-mono text-muted-foreground hover:text-foreground hover:bg-primary/10"
                >
                  <Download />
                  <span>{t("Установить приложение")}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              {user ? (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    tooltip={t("Logout")}
                    onClick={handleLogout}
                    disabled={logout.isPending}
                    className="font-mono text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                  >
                    <LogOut />
                    <span>
                      {logout.isPending ? t("Logging out...") : t("Logout")}
                    </span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ) : (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    tooltip={t("Connect Steam")}
                    className="font-mono bg-primary text-primary-foreground cta-glow data-[active=true]:bg-primary data-[active=true]:text-primary-foreground"
                  >
                    <Link href="/auth">
                      <LogIn />
                      <span>{t("Connect Steam")}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
            </SidebarMenu>

            <p className="px-2 pt-1 pb-0.5 text-[9px] font-mono text-muted-foreground/50 group-data-[collapsible=icon]:hidden">
              {t("Ctrl + B — свернуть панель")}
            </p>
          </SidebarFooter>
        </Sidebar>

        {/* ============ Main area with slim HUD topbar ============ */}
        <SidebarInset className="bg-transparent">
          {hasAuthServiceIssue && (
            <div className="border-b border-destructive/35 bg-destructive/15 px-4 py-2 text-center text-xs text-destructive font-mono">
              {t(
                "Auth service is temporarily unavailable. You may browse the marketplace, but profile actions can fail until the backend recovers.",
              )}
            </div>
          )}
          <header className="border-b border-primary/20 bg-background/85 backdrop-blur sticky top-0 z-40 scanline-overlay pt-[env(safe-area-inset-top)]">
            <div className="container mx-auto px-4 h-14 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <SidebarTrigger className="text-muted-foreground hover:text-primary hover:bg-primary/10 shrink-0" />
                <Link href="/" className="md:hidden shrink-0">
                  <span className="font-bold text-base tracking-tight font-sans text-foreground inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-primary status-pulse" />
                    YUDI <span className="text-primary">ARENA</span>
                  </span>
                </Link>
                <div className="hidden md:flex items-center gap-2 text-xs font-mono uppercase tracking-[0.22em] text-muted-foreground min-w-0">
                  <span className="text-primary/70">▸</span>
                  <span className="truncate">{pageTitle}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <LanguageSwitcher compact />
                <span className="hidden sm:inline-flex text-[10px] font-mono uppercase tracking-wider px-2 py-1 rounded border border-primary/30 text-primary bg-primary/10">
                  {t("Live")}
                </span>
                <span className="hidden sm:inline-flex text-[10px] font-mono uppercase tracking-wider px-2 py-1 rounded border border-border bg-card/50 text-muted-foreground">
                  CS2
                </span>
              </div>
            </div>
          </header>

          <main className="flex-1 container mx-auto px-4 py-8 relative z-10 reveal-rise min-w-0">
            {children}
          </main>

          <footer className="border-t border-primary/20 py-5 text-center bg-background/80 backdrop-blur scanline-overlay pb-[env(safe-area-inset-bottom)]">
            <p className="text-xs font-mono text-muted-foreground">
              {t("YUDI ARENA // High-velocity CS2 Skin Trading Interface")}
            </p>
            <div className="mt-2 flex justify-center gap-4 text-xs font-mono text-muted-foreground">
              <Link href="/legal">{t("Privacy & Terms")}</Link>
              <Link href="/support">{t("Support")}</Link>
            </div>
          </footer>
        </SidebarInset>

        {/* ============ PWA install banner + instructions ============ */}
        <PwaInstallPrompts />
      </SidebarProvider>
    </div>
  );
}
