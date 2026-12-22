import { Languages } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Compact RU/EN toggle. Renders as an icon+pill row for the sidebar footer
 * and a borderless compact variant for the slim HUD topbar.
 */
export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { lang, setLang } = useI18n();

  if (compact) {
    return (
      <div
        role="group"
        aria-label="Language"
        className="flex items-center rounded border border-border bg-card/50 font-mono text-[10px] uppercase tracking-wider"
      >
        {(["ru", "en"] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setLang(option)}
            aria-pressed={lang === option}
            className={cn(
              "px-1.5 py-1 transition-colors first:rounded-l last:rounded-r",
              lang === option
                ? "bg-primary/20 text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label="Language"
      className="mx-2 mb-1 flex items-center gap-2 rounded-lg border border-border/70 bg-card/40 px-2 py-1.5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:mx-0"
    >
      <Languages className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-data-[collapsible=icon]:hidden" />
      <div className="flex flex-1 items-center gap-1 group-data-[collapsible=icon]:flex-col">
        {(["ru", "en"] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setLang(option)}
            aria-pressed={lang === option}
            title={option === "ru" ? "Русский" : "English"}
            className={cn(
              "flex-1 rounded px-2 py-1 font-mono text-[10px] uppercase tracking-wider transition-all group-data-[collapsible=icon]:px-1",
              lang === option
                ? "bg-primary/20 text-primary shadow-[0_0_12px_-4px] shadow-primary/80"
                : "text-muted-foreground hover:bg-primary/10 hover:text-foreground",
            )}
          >
            {option === "ru" ? "Рус" : "Eng"}
          </button>
        ))}
      </div>
    </div>
  );
}
