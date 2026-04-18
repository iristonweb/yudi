import { useState } from "react";
import { useParams, Link } from "wouter";
import { useGetMarketplaceItemById } from "@workspace/api-client-react";
import Layout from "@/components/layout";
import BuyTradeDialog from "@/components/buy-trade-dialog";
import { Button } from "@/components/ui/button";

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

  if (error || !item) {
    return (
      <Layout>
        <div className="max-w-2xl mx-auto text-center py-16">
          <p className="text-muted-foreground font-mono">Предмет не найден.</p>
          <Link href="/">
            <Button variant="link" className="mt-4 font-mono text-primary">
              На маркетплейс
            </Button>
          </Link>
        </div>
      </Layout>
    );
  }

  const img = iconUrl(item.iconUrl);

  return (
    <Layout>
      <div className="max-w-2xl mx-auto space-y-6">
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

        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="aspect-[4/3] bg-gradient-to-br from-background to-card/80 flex items-center justify-center p-8">
            {img ? (
              <img
                src={img}
                alt={item.marketHashName}
                className="max-h-64 object-contain drop-shadow-lg"
              />
            ) : (
              <span className="text-muted-foreground font-mono text-sm">No image</span>
            )}
          </div>
          <div className="p-6 space-y-4">
            <div>
              <h1 className="text-xl font-bold">{item.marketHashName}</h1>
              {item.condition && (
                <p className="text-sm text-muted-foreground font-mono mt-1">
                  {conditionLabel(item.condition)}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 font-mono text-sm">
              <div className="rounded border border-primary/20 bg-primary/5 p-3">
                <p className="text-xs text-muted-foreground">BOT</p>
                <p className="text-lg font-bold text-primary">
                  ${item.previewBotTotal.toFixed(2)}
                </p>
              </div>
              <div className="rounded border border-yellow-400/20 bg-yellow-400/5 p-3">
                <p className="text-xs text-muted-foreground">P2P</p>
                <p className="text-lg font-bold text-yellow-400">
                  ${item.previewP2pTotal.toFixed(2)}
                </p>
              </div>
            </div>
            {item.float != null && (
              <p className="text-xs font-mono text-muted-foreground">
                Float: {item.float}
              </p>
            )}
            <Button className="w-full font-mono" onClick={() => setBuyOpen(true)}>
              Buy
            </Button>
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
