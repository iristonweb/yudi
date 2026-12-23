import { useEffect, useMemo, useState } from "react";
import itemPlaceholder from "@/assets/item-placeholder.svg";

/**
 * Steam CDN candidates for icon paths. The catalog stores either a full URL
 * or a bare icon path; images load from any of the three Steam CDNs and
 * fall back in order when one CDN fails or the path is stale.
 */
const STEAM_IMAGE_CDNS = [
  "https://community.cloudflare.steamstatic.com/economy/image",
  "https://community.akamai.steamstatic.com/economy/image",
  "https://community.steamstatic.com/economy/image",
];

export function steamIconCandidates(
  full: string | null | undefined,
): string[] {
  if (!full) return [];
  if (full.startsWith("http")) return [full];
  return STEAM_IMAGE_CDNS.map((base) => `${base}/${full}`);
}

interface SteamImageProps {
  iconUrl: string | null | undefined;
  alt: string;
  className?: string;
}

/**
 * Item image with the CDN fallback chain + placeholder. Used by the
 * marketplace grid cards, the hero floating previews, and anywhere else
 * catalog images render — so a broken CDN never yields an empty box.
 */
export function SteamImage({ iconUrl, alt, className }: SteamImageProps) {
  const candidates = useMemo(
    () => steamIconCandidates(iconUrl),
    [iconUrl],
  );
  const [index, setIndex] = useState(0);
  useEffect(() => {
    setIndex(0);
  }, [iconUrl]);
  const src = candidates[index] ?? itemPlaceholder;
  return (
    <img
      src={src}
      alt={candidates.length > 0 ? alt : `${alt} placeholder`}
      loading="lazy"
      className={className}
      onError={() => {
        if (index < candidates.length) setIndex((prev) => prev + 1);
      }}
    />
  );
}
