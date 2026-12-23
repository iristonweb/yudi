import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { QueryErrorState } from "./query-state";
import { LanguageProvider } from "@/lib/i18n";

describe("QueryErrorState", () => {
  it("renders generic error fallback", () => {
    render(
      <LanguageProvider>
        <QueryErrorState error={new Error("boom")} />
      </LanguageProvider>,
    );
    expect(
      screen.getByText("Не удалось загрузить данные. Попробуйте ещё раз."),
    ).toBeInTheDocument();
    expect(screen.getByText("boom")).toBeInTheDocument();
  });
});
