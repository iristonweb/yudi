const PIPE_VARIANTS_REGEX = /[|｜]/g;

export function normalizeMarketHashName(marketHashName: string): string {
  return marketHashName
    .replace(PIPE_VARIANTS_REGEX, "|")
    .replace(/\s*\|\s*/g, " | ")
    .replace(/\s+/g, " ")
    .trim();
}

export function splitMarketHashName(
  marketHashName: string,
): { title: string; subtitle: string } {
  const normalized = normalizeMarketHashName(marketHashName);
  const [base = normalized, ...rest] = normalized.split("|");
  return {
    title: base.trim() || normalized,
    subtitle: rest.join("|").trim(),
  };
}
