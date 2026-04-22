import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { QueryErrorState } from "./query-state";

describe("QueryErrorState", () => {
  it("renders generic error fallback", () => {
    render(<QueryErrorState error={new Error("boom")} />);
    expect(screen.getByText("Failed to load data. Please try again.")).toBeInTheDocument();
    expect(screen.getByText("boom")).toBeInTheDocument();
  });
});
