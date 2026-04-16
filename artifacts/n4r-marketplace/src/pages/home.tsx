import { Link } from "wouter";
import Layout from "@/components/layout";

const MOCK_ITEMS = [
  { id: 1, name: "AK-47 | Redline", sub: "Field-Tested", price: 24.50, type: "Rifle", tradeType: "bot" },
  { id: 2, name: "AWP | Dragon Lore", sub: "Field-Tested", price: 1899.00, type: "Sniper Rifle", tradeType: "p2p" },
  { id: 3, name: "M4A4 | Howl", sub: "Minimal Wear", price: 1250.00, type: "Rifle", tradeType: "p2p" },
  { id: 4, name: "Karambit | Doppler", sub: "Factory New", price: 580.00, type: "Knife", tradeType: "bot" },
  { id: 5, name: "Desert Eagle | Blaze", sub: "Factory New", price: 89.00, type: "Pistol", tradeType: "bot" },
  { id: 6, name: "USP-S | Kill Confirmed", sub: "Minimal Wear", price: 45.00, type: "Pistol", tradeType: "p2p" },
];

export default function Home() {
  return (
    <Layout>
      <div className="space-y-8">
        {/* Hero */}
        <div className="bg-card border border-border rounded-lg p-8 relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-r from-primary/5 to-transparent pointer-events-none" />
          <div className="relative">
            <p className="text-xs font-mono text-primary uppercase tracking-widest mb-2">
              CS2 Skin Marketplace
            </p>
            <h1 className="text-3xl font-bold tracking-tight mb-3">
              Trade with full transparency.
            </h1>
            <p className="text-muted-foreground font-mono text-sm max-w-lg">
              Every price calculated by a deterministic formula: base + liquidity_fee + spread.
              No surprises. Bot trades execute instantly. P2P trades save you up to 5%.
            </p>
            <div className="flex gap-3 mt-6">
              <Link href="/pricing">
                <button className="text-sm font-mono bg-primary text-primary-foreground px-4 py-2 rounded hover:opacity-90 transition-opacity">
                  See Pricing
                </button>
              </Link>
              <Link href="/auth">
                <button className="text-sm font-mono border border-border text-muted-foreground px-4 py-2 rounded hover:text-foreground hover:border-primary/50 transition-colors">
                  Connect Steam
                </button>
              </Link>
            </div>
          </div>
        </div>

        {/* Stats bar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: "24h Volume", value: "$1.2M" },
            { label: "Active Listings", value: "8,432" },
            { label: "Bot Trades", value: "3,210" },
            { label: "P2P Trades", value: "1,842" },
          ].map(({ label, value }) => (
            <div
              key={label}
              className="bg-card border border-border rounded-lg p-4"
            >
              <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                {label}
              </p>
              <p className="text-xl font-bold font-mono mt-1">{value}</p>
            </div>
          ))}
        </div>

        {/* Listings */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold tracking-tight">Featured Listings</h2>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-muted-foreground">
                {MOCK_ITEMS.length} items
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {MOCK_ITEMS.map((item) => (
              <div
                key={item.id}
                className="bg-card border border-border rounded-lg overflow-hidden group hover:border-primary/40 transition-colors cursor-pointer"
                data-testid={`item-card-${item.id}`}
              >
                <div className="aspect-[4/3] bg-background relative p-6 flex items-center justify-center">
                  <div className="w-20 h-20 bg-primary/10 rounded-lg border border-primary/20 flex items-center justify-center">
                    <span className="text-2xl font-bold font-mono text-primary/40">
                      {item.name.split(" ")[0][0]}
                    </span>
                  </div>
                  <div className="absolute top-2 right-2">
                    <span
                      className={`text-xs font-mono px-2 py-1 rounded border ${
                        item.tradeType === "bot"
                          ? "text-primary bg-primary/10 border-primary/20"
                          : "text-yellow-400 bg-yellow-400/10 border-yellow-400/20"
                      }`}
                    >
                      {item.tradeType.toUpperCase()}
                    </span>
                  </div>
                </div>
                <div className="p-4 space-y-2">
                  <div>
                    <p className="text-xs font-mono text-muted-foreground">{item.type}</p>
                    <p className="font-medium text-sm">{item.name}</p>
                    <p className="text-xs text-muted-foreground font-mono">{item.sub}</p>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="font-mono font-bold text-primary">
                      ${item.price.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                    </span>
                    <Link href="/auth">
                      <button className="text-xs font-mono bg-primary/10 text-primary px-3 py-1.5 rounded border border-primary/20 hover:bg-primary hover:text-primary-foreground transition-colors">
                        Buy
                      </button>
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* How it works */}
        <div className="bg-card border border-border rounded-lg p-6 space-y-4">
          <h2 className="font-bold tracking-tight">How It Works</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm font-mono">
            {[
              {
                step: "01",
                title: "Connect Steam",
                desc: "Link your Steam account via OpenID. Your inventory is synced automatically.",
              },
              {
                step: "02",
                title: "Choose Bot or P2P",
                desc: "Bot: instant execution, ~8% markup. P2P: up to 60 min wait, ~3% markup.",
              },
              {
                step: "03",
                title: "Guaranteed SLA",
                desc: "Withdrawals have a 30-minute SLA. Breach it and we compensate automatically.",
              },
            ].map(({ step, title, desc }) => (
              <div key={step} className="space-y-2">
                <p className="text-primary font-bold text-lg">{step}</p>
                <p className="font-bold text-foreground">{title}</p>
                <p className="text-muted-foreground text-xs leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Layout>
  );
}
