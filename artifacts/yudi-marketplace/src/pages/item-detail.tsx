import { useState } from "react";
import { useParams, Link } from "wouter";
import { useGetMarketplaceItemById } from "@workspace/api-client-react";
import Layout from "@/components/layout";
import { useI18n } from "@/lib/i18n";
import BuyTradeDialog from "@/components/buy-trade-dialog";
import { Button } from "@/components/ui/button";
import { splitMarketHashName } from "@/lib/market-hash";
import { QueryErrorState } from "@/components/query-state";

const CDN_BASE = "https://community.cloudflare.steamstatic.com/economy/image";

function iconUrl(full: string | null | undefined): string | null {
  if (!full) return null;
  if (full.startsWith("http")) return full;
  return `${CDN_BASE}/${full}`;
}

function conditionLabel(c: string | null | undefined): string {
  if (!c) return "";
  return c
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export default function ItemDetail() {
  const { t } = useI18n();
  const params = useParams<{ itemId: string }>();
  const itemId = parseInt(params.itemId ?? "0", 10);
  const { data: item, isLoading, error } = useGetMarketplaceItemById(itemId);
  const [buyOpen, setBuyOpen] = useState(false);

  if (isLoading) {
    return (
      <Layout>
        <div className="max-w-2xl mx-auto space-y-4">
          <div className="h-8 w-48 bg-card border border-border rounded animate-pulse" />
          <div className="h-64 bg-card border border-border rounded animate-pulse" />
        </div>
      </Layout>
    );
  }

  if (error) {
    return (
      <Layout>
        <div className="max-w-2xl mx-auto py-16">
          <QueryErrorState error={error} />
          <div className="text-center mt-4">
            <Link href="/">
              <Button variant="link" className="font-mono text-primary">
                Back to marketplace
              </Button>
            </Link>
          </div>
        </div>
      </Layout>
    );
  }

  if (!item) {
    return (
      <Layout>
        <div className="max-w-2xl mx-auto text-center py-16">
          <p className="text-muted-foreground font-mono">{t("Предмет не найден.")}</p>
          <Link href="/">
            <Button variant="link" className="mt-4 font-mono text-primary">
              {t("На маркетплейс")}
            </Button>
          </Link>
        </div>
      </Layout>
    );
  }

  const img = iconUrl(item.iconUrl);
  const { title, subtitle } = splitMarketHashName(item.marketHashName);

  return (
    <Layout>
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex items-center gap-3">
          <Link href="/">
            <button
              type="button"
              className="text-xs font-mono text-muted-foreground hover:text-foreground transition-colors"
            >
              Marketplace
            </button>
          </Link>
          <span className="text-muted-foreground">/</span>
          <span className="text-xs font-mono truncate">{item.marketHashName}</span>
        </div>

        <div className="grid lg:grid-cols-[1.2fr_1fr] gap-6">
          <div className="market-panel overflow-hidden p-0">
            <div className="relative aspect-[16/11] bg-gradient-to-br from-background via-card/90 to-card/40 flex items-center justify-center p-8">
              <div className="absolute inset-0 market-card-glow opacity-70" />
              {img ? (
                <img
                  src={img}
                  alt={item.marketHashName}
                  className="relative z-10 max-h-80 object-contain drop-shadow-[0_16px_34px_rgba(0,0,0,0.6)]"
                />
              ) : (
                <span className="text-muted-foreground font-mono text-sm">{t("No image")}</span>
              )}
            </div>
            <div className="p-6 border-t border-border/80">
              <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
              <p className="text-sm text-muted-foreground font-mono mt-1">
                {[subtitle, conditionLabel(item.condition)].filter(Boolean).join(" · ")}
              </p>
              {item.float != null && (
                <div className="mt-4">
                  <div className="flex justify-between text-xs font-mono text-muted-foreground">
                    <span>{t("Float Value")}</span>
                    <span>{item.float.toFixed(6)}</span>
                  </div>
                  <div className="mt-1 h-1.5 bg-border rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full"
                      style={{ width: `${Math.min(item.float * 100, 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <div className="market-panel p-5 space-y-4">
              <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                Price Matrix
              </p>
              <div className="grid grid-cols-2 gap-3 font-mono text-sm">
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
                  <p className="text-xs text-muted-foreground">BOT</p>
                  <p className="text-xl font-bold text-primary">
                    ${item.previewBotTotal.toFixed(2)}
                  </p>
                </div>
                <div className="rounded-lg border border-amber-400/20 bg-amber-400/5 p-3">
                  <p className="text-xs text-muted-foreground">P2P</p>
                  <p className="text-xl font-bold text-amber-300">
                    ${item.previewP2pTotal.toFixed(2)}
                  </p>
                </div>
              </div>
              <div className="rounded-lg border border-border/80 bg-card/60 p-3 text-xs font-mono text-muted-foreground space-y-1">
                <p>Category: {item.weaponCategory}</p>
                <p>Status: {item.status}</p>
                <p>{t("Source: Steam inventory sync")}</p>
              </div>
              <Button className="w-full font-mono" onClick={() => setBuyOpen(true)}>
                Buy
              </Button>
            </div>

            <div className="market-panel p-5">
              <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">
                Trust Layer
              </p>
              <ul className="text-xs font-mono text-muted-foreground space-y-1.5">
                <li>{t("— Deterministic BOT/P2P pricing with transparent formula")}</li>
                <li>{t("— Steam-authenticated ownership checks")}</li>
                <li>{t("— SLA-backed trade operations")}</li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      <BuyTradeDialog
        item={item}
        open={buyOpen}
        onOpenChange={setBuyOpen}
      />
    </Layout>
  );
}
