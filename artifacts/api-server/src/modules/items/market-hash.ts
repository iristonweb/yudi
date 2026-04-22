export interface ParsedMarketHashName {
  normalized: string;
  baseName: string;
  skinName: string;
}

const PIPE_VARIANTS_REGEX = /[|｜]/g;

export function normalizeMarketHashName(marketHashName: string): string {
  return marketHashName
    .replace(PIPE_VARIANTS_REGEX, "|")
    .replace(/\s*\|\s*/g, " | ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseMarketHashName(marketHashName: string): ParsedMarketHashName {
  const normalized = normalizeMarketHashName(marketHashName);
  const [baseRaw = normalized, ...rest] = normalized.split("|");
  return {
    normalized,
    baseName: baseRaw.trim(),
    skinName: rest.join("|").trim(),
  };
}

export function weaponCategoryFromHashName(marketHashName: string): string {
  const { baseName } = parseMarketHashName(marketHashName);
  const base = baseName.toLowerCase();

  if (
    /(?:^| )(knife|bayonet|daggers)\b/.test(base) ||
    /^(?:★\s*)?(bayonet|flip knife|gut knife|karambit|m9 bayonet|huntsman knife|falchion knife|bowie knife|butterfly knife|shadow daggers|ursus knife|navaja knife|stiletto knife|talon knife|classic knife|paracord knife|survival knife|nomad knife|skeleton knife|kukri knife)/.test(
      base,
    )
  ) {
    return "Knife";
  }

  if (/^(ak-47|m4a4|m4a1|galil|famas|aug|sg[- ]?553)/.test(base)) {
    return "Rifle";
  }

  if (/^(awp|ssg[- ]?08|scar-20|g3sg1)/.test(base)) {
    return "Sniper Rifle";
  }

  if (
    /^(glock|usp|p250|desert|tec-9|cz75|five-seven|dual|p2000|r8)/.test(base)
  ) {
    return "Pistol";
  }

  return "Other";
}

export function titleFromMarketHashName(
  marketHashName: string,
): { title: string; subtitle: string } {
  const { normalized, baseName, skinName } = parseMarketHashName(marketHashName);
  return {
    title: baseName || normalized,
    subtitle: skinName,
  };
}
