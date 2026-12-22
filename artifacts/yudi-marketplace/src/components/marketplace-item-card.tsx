import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import type { MarketplaceItem } from "@workspace/api-client-react";
import { motion } from "framer-motion";
import { splitMarketHashName } from "@/lib/market-hash";
import itemPlaceholder from "@/assets/item-placeholder.svg";

const STEAM_IMAGE_CDNS = [
  "https://community.cloudflare.steamstatic.com/economy/image",
  "https://community.akamai.steamstatic.com/economy/image",
  "https://community.steamstatic.com/economy/image",
];

function iconCandidates(full: string | null | undefined): string[] {
  if (!full) return [];
  if (full.startsWith("http")) return [full];
  return STEAM_IMAGE_CDNS.map((base) => `${base}/${full}`);
}

function conditionLabel(c: string | null | undefined): string {
  if (!c) return "";
  return c
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

interface MarketplaceItemCardProps {
  item: MarketplaceItem;
  tradeDisplay: "all" | "bot" | "p2p";
  onBuy(item: MarketplaceItem): void;
}

export default function MarketplaceItemCard({
  item,
  tradeDisplay,
  onBuy,
}: MarketplaceItemCardProps) {
  const { title, subtitle } = splitMarketHashName(item.marketHashName);
  const wear = conditionLabel(item.condition);
  const imageCandidates = useMemo(() => iconCandidates(item.iconUrl), [item.iconUrl]);
  const [imageIndex, setImageIndex] = useState(0);
  const img = imageCandidates[imageIndex] ?? null;
  const imageSrc = img ?? itemPlaceholder;
  useEffect(() => {
    setImageIndex(0);
  }, [item.iconUrl]);
  const priceBot = item.previewBotTotal;
  const priceP2p = item.previewP2pTotal;
  const priceMain =
    tradeDisplay === "p2p" ? priceP2p : tradeDisplay === "bot" ? priceBot : priceBot;

  return (
    <motion.div
      whileHover={{ y: -3, rotateX: 1.5, rotateY: -1.5 }}
      transition={{ duration: 0.2 }}
      className="market-card group rounded-xl border border-border/80 overflow-hidden scanline-overlay min-w-0"
      data-testid={`item-card-${item.id}`}
    >
      <Link href={`/items/${item.id}`}>
        <div className="relative aspect-square flex items-center justify-center p-3 cursor-pointer overflow-hidden">
          <div className="absolute inset-0 market-card-glow opacity-60 group-hover:opacity-100 transition-opacity" />
          <div className="absolute inset-0 bg-gradient-to-t from-background/40 via-transparent to-primary/10 opacity-70" />
          <img
            src={imageSrc}
            alt={img ? item.marketHashName : `${item.marketHashName} placeholder`}
            className="relative z-10 w-24 h-24 sm:w-28 sm:h-28 object-contain group-hover:scale-110 transition-transform duration-300 drop-shadow-[0_8px_24px_rgba(0,0,0,0.5)] float-tilt"
            onError={() => {
              if (!img) return;
              setImageIndex((prev) => prev + 1);
            }}
          />
          <div className="absolute top-2 left-2">
            <span className="text-[9px] font-mono uppercase tracking-wider text-muted-foreground bg-background/70 px-1.5 py-0.5 rounded-md border border-border/60">
              {item.weaponCategory}
            </span>
          </div>
          <div className="absolute top-2 right-2 flex flex-col items-end gap-1">
            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-md border text-primary bg-primary/10 border-primary/30">
              BOT ${priceBot.toFixed(2)}
            </span>
            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-md border text-amber-300 bg-amber-500/10 border-amber-500/30">
              P2P ${priceP2p.toFixed(2)}
            </span>
          </div>
        </div>
      </Link>
      <div className="p-3 border-t border-border/70 space-y-1.5">
        <div>
          <p className="font-semibold text-[13px] leading-tight truncate">{title}</p>
          <p className="text-[11px] text-muted-foreground font-mono truncate">
            {[subtitle, wear].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex items-center justify-between pt-0.5 gap-2">
          <div className="font-mono font-bold text-primary text-sm">
            {tradeDisplay === "all" ? (
              <span>
                ${priceBot.toFixed(2)}{" "}
                <span className="text-amber-300 text-[11px] font-normal">
                  / ${priceP2p.toFixed(2)} P2P
                </span>
              </span>
            ) : (
              <span>${priceMain.toFixed(2)}</span>
            )}
          </div>
          <button
            type="button"
            className="text-[11px] font-mono bg-primary/15 text-primary px-2.5 py-1 rounded-md border border-primary/25 hover:bg-primary hover:text-primary-foreground transition-colors shrink-0 cta-glow"
            onClick={() => onBuy(item)}
          >
            Buy
          </button>
        </div>
      </div>
    </motion.div>
  );
}
