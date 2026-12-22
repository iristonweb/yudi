import { useState, useEffect } from "react";
import { useListWithdrawals } from "@workspace/api-client-react";
import { motion } from "framer-motion";
import { Banknote } from "lucide-react";
import Layout from "@/components/layout";
import { QueryErrorState } from "@/components/query-state";
import { formatPriceUsd } from "@/hooks/use-market-data";
import { useI18n } from "@/lib/i18n";

const STATUS_COLORS: Record<string, string> = {
  queued: "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
  processing: "text-blue-400 bg-blue-400/10 border-blue-400/20",
  sent: "text-cyan-400 bg-cyan-400/10 border-cyan-400/20",
  completed: "text-emerald-400 bg-emerald-400/10 border-emerald-400/20",
  failed: "text-red-500 bg-red-500/10 border-red-500/20",
  sla_breached: "text-orange-500 bg-orange-500/10 border-orange-500/20",
  compensated: "text-purple-400 bg-purple-400/10 border-purple-400/20",
};

/** RU display names for withdrawal statuses; EN comes from the i18n dict. */
const STATUS_LABELS_RU: Record<string, string> = {
  queued: "В очереди",
  processing: "В обработке",
  sent: "Отправлен",
  completed: "Завершён",
  failed: "Ошибка",
  sla_breached: "SLA нарушен",
  compensated: "Компенсирован",
};

function SlaTimer({
  deadline,
  status,
  expiredLabel,
}: {
  deadline: string;
  status: string;
  expiredLabel: string;
}) {
  const [remaining, setRemaining] = useState(
    () => new Date(deadline).getTime() - Date.now(),
  );

  useEffect(() => {
    if (["completed", "failed", "sla_breached", "compensated"].includes(status)) return;
    const id = setInterval(() => {
      setRemaining(new Date(deadline).getTime() - Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [deadline, status]);

  if (remaining <= 0) {
    return (
      <span className="text-red-500 text-xs font-mono font-bold">{expiredLabel}</span>
    );
  }

  const totalSec = Math.floor(remaining / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const pct = Math.max(0, Math.min(100, (remaining / (30 * 60 * 1000)) * 100));
  const color = pct > 50 ? "bg-emerald-500" : pct > 20 ? "bg-yellow-500" : "bg-red-500";

  return (
    <div className="flex items-center gap-2">
      <div className="w-20 h-1 bg-border rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs font-mono text-muted-foreground tabular-nums">
        {mins}:{secs.toString().padStart(2, "0")} SLA
      </span>
    </div>
  );
}

export default function Withdrawals() {
  const { t } = useI18n();
  const { data, isLoading, isError, error, refetch } = useListWithdrawals({
    limit: 20,
    offset: 0,
  });

  return (
    <Layout>
      <div className="space-y-6">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="hud-panel yudi-particles p-5 flex items-center justify-between scanline-overlay relative overflow-hidden"
        >
          <div>
            <p className="text-xs font-mono text-primary uppercase tracking-[0.32em] mb-2">
              YUDI WITHDRAWAL DESK
            </p>
            <h1 className="text-xl font-bold tracking-tight flex items-center gap-3">
              <Banknote className="h-5 w-5 text-primary" />
              {t("Контроль выводов")}
            </h1>
            <p className="text-sm text-muted-foreground font-mono mt-1">
              {t("Заявки с SLA-трекингом — гарантия 30 минут")}
            </p>
          </div>
          {data && (
            <span className="text-sm font-mono text-muted-foreground border border-primary/25 bg-primary/10 px-2 py-1 rounded shrink-0">
              {t("всего")}: {data.total}
            </span>
          )}
        </motion.div>

        {/* SLA explanation banner */}
        <div className="hud-panel p-4 flex items-start gap-4">
          <div
            className="text-xs font-mono text-primary border border-primary/30 rounded px-2 py-1"
            aria-hidden
          >
            SLA
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold">{t("30-минутный SLA")}</p>
            <p className="text-xs font-mono text-muted-foreground">
              {t(
                "Все выводы выполняются в течение 30 минут. При нарушении дедлайна — автоматическая компенсация без заявок.",
              )}
            </p>
          </div>
        </div>

        {isLoading && (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-20 bg-card border border-border rounded animate-pulse"
              />
            ))}
          </div>
        )}

        {!isLoading && isError && (
          <QueryErrorState
            error={error}
            retryLabel={t("Повторить выводы")}
            onRetry={() => {
              void refetch();
            }}
          />
        )}

        {!isError && data && data.withdrawals.length === 0 && (
          <div className="hud-panel p-12 text-center">
            <p className="text-muted-foreground font-mono text-sm">
              {t("Запросов на вывод пока нет.")}
            </p>
          </div>
        )}

        {!isError && data && data.withdrawals.length > 0 && (
          <div className="space-y-2">
            {data.withdrawals.map((w, idx) => (
              <motion.div
                key={w.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(idx * 0.03, 0.25), duration: 0.3 }}
              >
                <div
                  className="hud-panel p-4 hover:border-primary/35 transition-colors"
                  data-testid={`withdrawal-row-${w.id}`}
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center gap-3 flex-wrap">
                        <p className="font-mono text-sm font-medium">
                          {t("Вывод")} #{w.id}
                        </p>
                        {w.slaBreached && (
                          <span className="text-xs font-mono text-orange-500 bg-orange-500/10 border border-orange-500/20 px-2 py-0.5 rounded">
                            {t("SLA НАРУШЕН")}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground font-mono">
                        {t("Предмет")} #{w.itemId}
                      </p>
                      <SlaTimer
                        deadline={w.slaDeadlineAt}
                        status={w.status}
                        expiredLabel={t("Время вышло")}
                      />
                      {w.compensationAmount && (
                        <p className="text-xs font-mono text-purple-400">
                          {t("Компенсация")}: {formatPriceUsd(w.compensationAmount)}
                        </p>
                      )}
                    </div>

                    <span
                      className={`text-xs font-mono px-2 py-1 rounded border shrink-0 ${
                        STATUS_COLORS[w.status] ??
                        "text-muted-foreground bg-muted/10 border-border"
                      }`}
                    >
                      {t(STATUS_LABELS_RU[w.status] ?? w.status.replace("_", " "))}
                    </span>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </Layout>
  );
}
