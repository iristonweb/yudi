import { describe, expect, it } from "vitest";
import {
  normalizeMarketHashName,
  parseMarketHashName,
  titleFromMarketHashName,
  weaponCategoryFromHashName,
} from "./market-hash.js";

describe("market hash parser", () => {
  it("normalizes fullwidth separators and spacing", () => {
    expect(normalizeMarketHashName("★ Karambit｜ Doppler")).toBe(
      "★ Karambit | Doppler",
    );
  });

  it("splits title/subtitle safely for knife names", () => {
    expect(parseMarketHashName("★ StatTrak™ M9 Bayonet | Lore")).toEqual({
      normalized: "★ StatTrak™ M9 Bayonet | Lore",
      baseName: "★ StatTrak™ M9 Bayonet",
      skinName: "Lore",
    });
  });

  it("detects knife category", () => {
    expect(weaponCategoryFromHashName("★ Karambit | Fade")).toBe("Knife");
  });

  it("returns title fallback when separator is missing", () => {
    expect(titleFromMarketHashName("AWP Asiimov")).toEqual({
      title: "AWP Asiimov",
      subtitle: "",
    });
  });
});
