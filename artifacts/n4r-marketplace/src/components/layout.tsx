import { Link, useLocation } from "wouter";
import { useGetMe } from "@workspace/api-client-react";
import { clearToken } from "@/lib/auth";

interface LayoutProps {
  children: React.ReactNode;
}

export default function Layout({ children }: LayoutProps) {
  const [location] = useLocation();
  const { data: user } = useGetMe();

  const navLinks = [
    { href: "/", label: "Marketplace" },
    { href: "/trades", label: "Trades" },
    { href: "/withdrawals", label: "Withdrawals" },
    { href: "/pricing", label: "Pricing" },
  ];

  const handleLogout = () => {
    clearToken();
    window.location.href = "/";
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="border-b border-border bg-card sticky top-0 z-50">
        <div className="container mx-auto px-4 h-14 flex items-center justify-between gap-6">
          <div className="flex items-center gap-8">
            <Link href="/">
              <span className="font-bold text-lg tracking-tighter font-sans text-foreground">
                N4R
                <span className="text-primary">.</span>
              </span>
            </Link>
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
                  <div className="flex items-center gap-2 text-sm font-mono hover:text-primary transition-colors cursor-pointer">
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
                  onClick={handleLogout}
                  className="text-xs font-mono text-muted-foreground hover:text-destructive transition-colors"
                >
                  Logout
                </button>
              </div>
            ) : (
              <Link href="/auth">
                <button className="text-sm font-mono bg-primary text-primary-foreground px-3 py-1.5 rounded hover:opacity-90 transition-opacity">
                  Connect Steam
                </button>
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 container mx-auto px-4 py-6">{children}</main>

      <footer className="border-t border-border py-4 text-center">
        <p className="text-xs font-mono text-muted-foreground">
          N4R Marketplace — Transparent CS2 Skin Trading
        </p>
      </footer>
    </div>
  );
}
