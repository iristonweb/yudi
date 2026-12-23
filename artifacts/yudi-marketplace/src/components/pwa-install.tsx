import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Download, MonitorSmartphone, Share, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { useI18n } from "@/lib/i18n";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "yudi.install.dismissedAt";
const VISIT_KEY = "yudi.install.visited";
/** Re-offer the install banner after a dismissal once this much time passed. */
const REASK_AFTER_MS = 3 * 24 * 60 * 60 * 1000;
/** Delay before the first-time banner appears, so the page settles first. */
const FIRST_SHOW_DELAY_MS = 1400;

function isStandaloneDisplay(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosDevice(): boolean {
  if (/ipad|iphone|ipod/i.test(navigator.userAgent)) return true;
  // iPadOS 13+ identifies as desktop Safari but still has touch points.
  return /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
}

function readStorageNumber(key: string): number {
  try {
    return Number(window.localStorage.getItem(key) ?? 0);
  } catch {
    return 0;
  }
}

function writeStorageNumber(key: string, value: number): void {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    /* private mode — ignore */
  }
}

/**
 * Install flow for the YUDI ARENA PWA:
 * - auto banner on the first visit (Android/Chrome/Edge fire `beforeinstallprompt`;
 *   iOS gets step-by-step instructions because Safari has no install event);
 * - the sidebar button re-opens the flow any time via the `yudi:install-request` event;
 * - after a dismissal the banner waits REASK_AFTER_MS before showing again.
 */
export function PwaInstallPrompts() {
  const { t } = useI18n();
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [showBanner, setShowBanner] = useState(false);
  const [showManualDialog, setShowManualDialog] = useState(false);
  const [installing, setInstalling] = useState(false);

  /** Latest beforeinstallprompt event, readable from stable event handlers. */
  const deferredRef = useRef<BeforeInstallPromptEvent | null>(null);

  const iosDevice = isIosDevice();

  const openInstallFlow = useCallback(
    (deferred: BeforeInstallPromptEvent | null) => {
      if (isStandaloneDisplay()) {
        toast({
          title: t("YUDI ARENA уже установлен"),
          description: t("Вы работаете в режиме приложения."),
        });
        return;
      }
      if (deferred) {
        setShowBanner(true);
      } else {
        // No native prompt (iOS Safari, or the browser already dismissed it) —
        // show step-by-step instructions instead.
        setShowManualDialog(true);
      }
    },
    [],
  );

  // Capture the browser install event and decide whether to auto-show.
  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      const promptEvent = event as BeforeInstallPromptEvent;
      deferredRef.current = promptEvent;
      setDeferredPrompt(promptEvent);

      const dismissedAt = readStorageNumber(DISMISS_KEY);
      const recentlyDismissed = Date.now() - dismissedAt < REASK_AFTER_MS;
      if (!isStandaloneDisplay() && !recentlyDismissed) {
        setShowBanner(true);
      }
    };

    const onAppInstalled = () => {
      setShowBanner(false);
      setShowManualDialog(false);
      setDeferredPrompt(null);
      deferredRef.current = null;
      toast({
        title: t("YUDI ARENA установлен"),
        description: t("Иконка появится на рабочем столе через несколько секунд."),
      });
    };

    // Sidebar install button → open the flow with the freshest event.
    const onInstallRequest = () => {
      openInstallFlow(deferredRef.current);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    window.addEventListener("yudi:install-request", onInstallRequest);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
      window.removeEventListener("yudi:install-request", onInstallRequest);
    };
  }, [openInstallFlow]);

  // First-visit banner: on iOS there is no beforeinstallprompt at all,
  // so trigger the manual dialog path after a short delay.
  useEffect(() => {
    if (isStandaloneDisplay()) return undefined;
    if (readStorageNumber(VISIT_KEY) !== 0) return undefined;
    writeStorageNumber(VISIT_KEY, 1);

    const dismissedAt = readStorageNumber(DISMISS_KEY);
    const recentlyDismissed = Date.now() - dismissedAt < REASK_AFTER_MS;
    if (recentlyDismissed) return undefined;

    const timer = window.setTimeout(() => {
      if (isIosDevice()) {
        setShowManualDialog(true);
      } else if (deferredRef.current) {
        setShowBanner(true);
      } else {
        // No install event (Firefox, or the site is already installed) —
        // fall back to step-by-step instructions.
        setShowManualDialog(true);
      }
    }, FIRST_SHOW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const acceptInstall = useCallback(async () => {
    if (!deferredPrompt) {
      // Nothing to prompt with (event lost / not fired) — instructions instead.
      setShowBanner(false);
      setShowManualDialog(true);
      return;
    }
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setShowBanner(false);
        toast({
          title: t("Устанавливаем YUDI ARENA…"),
          description: t("Подтвердите установку в диалоге браузера."),
        });
      } else {
        writeStorageNumber(DISMISS_KEY, Date.now());
      }
    } finally {
      setDeferredPrompt(null);
      setInstalling(false);
      setShowBanner(false);
    }
  }, [deferredPrompt]);

  const dismissBanner = useCallback(() => {
    setShowBanner(false);
    writeStorageNumber(DISMISS_KEY, Date.now());
  }, []);

  return (
    <>
      {/* Floating install banner */}
      <AnimatePresence>
        {showBanner && (
          <motion.div
            key="yudi-install-banner"
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            className="fixed bottom-4 left-4 right-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:max-w-md z-[70]"
            role="dialog"
            aria-label={t("Установка приложения YUDI ARENA")}
          >
            <div className="hud-panel cta-glow relative flex items-start gap-3 bg-card/95 backdrop-blur px-4 py-3.5 rounded-xl border border-primary/30">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
                <MonitorSmartphone className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-mono text-sm font-semibold text-foreground">
                  {t("Установить YUDI ARENA")}
                </p>
                <p className="mt-0.5 text-xs font-mono text-muted-foreground leading-relaxed">
                  {t("Как настоящее приложение: с рабочего стола, в полный экран и без адресной строки.")}
                </p>
                <div className="mt-2.5 flex items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() => void acceptInstall()}
                    disabled={installing}
                    className="cta-glow font-mono text-xs"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {installing ? t("Ожидание…") : t("Установить")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={dismissBanner}
                    className="font-mono text-xs text-muted-foreground"
                  >
                    {t("Не сейчас")}
                  </Button>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissBanner}
                aria-label={t("Закрыть")}
                className="shrink-0 rounded-md p-1 text-muted-foreground/70 transition-colors hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Step-by-step instructions (iOS Safari / browsers without prompt) */}
      <Dialog open={showManualDialog} onOpenChange={setShowManualDialog}>
        <DialogContent className="hud-panel bg-card/95 border-primary/30 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-mono flex items-center gap-2">
              <Smartphone className="h-5 w-5 text-primary" />
              {iosDevice
                ? t("Установка на iPhone / iPad")
                : t("Установка на устройство")}
            </DialogTitle>
            <DialogDescription className="text-xs font-mono text-muted-foreground">
              {iosDevice
                ? t("Safari не поддерживает автоматическую установку — добавьте вручную:")
                : t("Ваш браузер не предложил установку автоматически — добавьте вручную:")}
            </DialogDescription>
          </DialogHeader>

          {iosDevice ? (
            <ol className="space-y-3 text-sm font-mono text-foreground">
              {[
                {
                  icon: <Share className="h-4 w-4 text-primary" />,
                  text: t('Нажмите кнопку «Поделиться» в панели Safari (квадрат со стрелкой вверх).'),
                },
                {
                  icon: <span className="text-primary font-bold">＋</span>,
                  text: t('Прокрутите список и выберите «На экран “Домой”».'),
                },
                {
                  icon: <Download className="h-4 w-4 text-primary" />,
                  text: t('Подтвердите — иконка YUDI ARENA появится на рабочем столе.'),
                },
              ].map((step, index) => (
                <li key={index} className="flex items-start gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-primary/30 bg-primary/10">
                    {step.icon}
                  </span>
                  <span className="pt-1.5 leading-relaxed">{step.text}</span>
                </li>
              ))}
            </ol>
          ) : (
            <ol className="space-y-3 text-sm font-mono text-foreground">
              {[
                {
                  tag: "⋮",
                  text: t("Chrome / Brave: меню «⋮» → «Установить приложение…» (Install app)."),
                },
                {
                  tag: "…",
                  text: t("Edge: меню «…» → «Приложения» → «Установить сайт как приложение»."),
                },
                {
                  tag: "☰",
                  text: t("Firefox / Safari на macOS: используйте функцию «Ярлык на рабочем столе» или drag-and-drop адреса."),
                },
              ].map((step, index) => (
                <li key={index} className="flex items-start gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-base text-primary">
                    {step.tag}
                  </span>
                  <span className="pt-1.5 leading-relaxed">{step.text}</span>
                </li>
              ))}
            </ol>
          )}

          <p className="text-[11px] font-mono text-muted-foreground/70 leading-relaxed">
            {t("После установки приложение открывается в полный экран, обновляется в фоне и работает быстрее — как нативное.")}
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
