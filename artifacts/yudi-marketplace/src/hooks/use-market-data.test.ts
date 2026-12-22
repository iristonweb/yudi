import { describe, expect, it } from "vitest";
import {
  formatPriceUsd,
  formatRelativeTime,
  formatWearShort,
  pluralRu,
} from "./use-market-data";

describe("pluralRu", () => {
  const cases: Array<[number, string]> = [
    [1, "один"],
    [2, "два"],
    [5, "много"],
    [11, "много"],
    [12, "много"],
    [14, "много"],
    [21, "один"],
    [22, "два"],
    [24, "два"],
    [25, "много"],
    [101, "один"],
    [111, "много"],
    [112, "много"],
    [121, "один"],
    [1000001, "один"],
    [1000002, "два"],
    [1000005, "много"],
    [1000011, "много"],
    [1000021, "один"],
  ];

  it.each(cases)("agrees %i → %s", (n, expected) => {
    expect(pluralRu(n, "один", "два", "много")).toBe(expected);
  });
});

describe("formatPriceUsd", () => {
  it("formats ru-RU digits with a trailing $", () => {
    expect(formatPriceUsd(7.15)).toContain("7,15");
    expect(formatPriceUsd(7.15).endsWith("$")).toBe(true);
  });

  it("groups thousands", () => {
    expect(formatPriceUsd(12345.67)).toContain("12");
    expect(formatPriceUsd(12345.67)).toContain("345,67");
  });

  it("renders a dash for null/NaN/Infinity", () => {
    expect(formatPriceUsd(null)).toBe("—");
    expect(formatPriceUsd(undefined)).toBe("—");
    expect(formatPriceUsd(Number.NaN)).toBe("—");
    expect(formatPriceUsd(Number.POSITIVE_INFINITY)).toBe("—");
  });
});

describe("formatWearShort", () => {
  it("maps known conditions", () => {
    expect(formatWearShort("factory_new")).toBe("FN");
    expect(formatWearShort("minimal_wear")).toBe("MW");
    expect(formatWearShort("field_tested")).toBe("FT");
    expect(formatWearShort("well_worn")).toBe("WW");
    expect(formatWearShort("battle_scarred")).toBe("BS");
  });

  it("falls back to the first two letters uppercased", () => {
    expect(formatWearShort("custom_condition")).toBe("CU");
  });

  it("is empty for missing data", () => {
    expect(formatWearShort(null)).toBe("");
    expect(formatWearShort(undefined)).toBe("");
  });
});

describe("formatRelativeTime", () => {
  it("says «только что» for fresh timestamps", () => {
    expect(formatRelativeTime(new Date().toISOString())).toBe("только что");
  });

  it("uses minutes for the last hour", () => {
    const iso = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    expect(formatRelativeTime(iso)).toBe("5 мин назад");
  });

  it("uses hours and days beyond that", () => {
    const hours = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    expect(formatRelativeTime(hours)).toBe("3 ч назад");
    const days = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    expect(formatRelativeTime(days)).toBe("2 дн назад");
  });

  it("is empty for missing or invalid input", () => {
    expect(formatRelativeTime(null)).toBe("");
    expect(formatRelativeTime(undefined)).toBe("");
    expect(formatRelativeTime("not-a-date")).toBe("");
  });
});
