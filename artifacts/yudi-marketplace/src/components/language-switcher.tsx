import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Compact RU/EN toggle for the slim HUD topbar (the only language switcher
 * surface — the sidebar footer one was removed as redundant).
 */
export function LanguageSwitcher() {
  const { lang, setLang } = useI18n();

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
          title={option === "ru" ? "Русский" : "English"}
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
