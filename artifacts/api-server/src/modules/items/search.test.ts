import { describe, expect, it } from "vitest";
import { escapeLikePattern, makeContainsLikePattern } from "./search.js";

describe("search pattern escaping", () => {
  it("escapes wildcard symbols", () => {
    expect(escapeLikePattern("100%_safe\\name")).toBe("100\\%\\_safe\\\\name");
  });

  it("wraps escaped input into contains pattern", () => {
    expect(makeContainsLikePattern("knife_%")).toBe("%knife\\_\\%%");
  });
});
