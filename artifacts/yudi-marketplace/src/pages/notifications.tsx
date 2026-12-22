import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Bell, CheckCheck } from "lucide-react";
import Layout from "@/components/layout";
import { apiFetch } from "@/lib/http";
import { useI18n } from "@/lib/i18n";

type NotificationRow = {
  id: number;
  channel: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
};

export default function NotificationsPage() {
  const { t } = useI18n();
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadRows = async () => {
    try {
      const payload = await apiFetch<{ notifications: NotificationRow[] }>(
        "/v1/notifications?limit=50",
      );
      setRows(payload.notifications);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("Не удалось загрузить уведомления"),
      );
    }
  };

  useEffect(() => {
    void loadRows();
  }, []);

  const markRead = async (id: number) => {
    try {
      await apiFetch(`/v1/notifications/${id}/read`, { method: "POST" });
      await loadRows();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("Не удалось отметить прочитанным"),
      );
    }
  };

  const unread = rows.filter((row) => !row.isRead).length;

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-5">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="hud-panel yudi-particles p-5 relative overflow-hidden"
        >
          <p className="text-xs font-mono text-primary uppercase tracking-[0.32em] mb-2">
            YUDI EVENT STREAM
          </p>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-3">
            <Bell className="h-6 w-6 text-primary" />
            {t("Уведомления")}
          </h1>
          <p className="text-xs font-mono text-muted-foreground mt-2">
            {t(
              "События сделок, кошелька, поддержки и безопасности — в приложении и на email.",
            )}
          </p>
          {unread > 0 && (
            <p className="mt-3 inline-flex text-[11px] font-mono px-2 py-1 rounded border border-primary/30 bg-primary/10 text-primary">
              {t("Непрочитанных")}: {unread}
            </p>
          )}
        </motion.div>

        {error && (
          <div className="border border-destructive/30 bg-destructive/10 rounded p-3 text-sm">
            {error}
          </div>
        )}

        <div className="market-panel p-4 space-y-2">
          {rows.map((row, idx) => (
            <motion.div
              key={row.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(idx * 0.03, 0.3), duration: 0.3 }}
              className={`rounded border p-3 text-xs font-mono transition-colors ${
                row.isRead
                  ? "border-border/60 bg-background/40"
                  : "border-primary/30 bg-primary/5"
              }`}
            >
              <div className="flex justify-between items-start gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">{row.title}</p>
                  <p className="text-muted-foreground mt-1">{row.message}</p>
                  <p className="text-[10px] text-muted-foreground mt-2">
                    {row.channel} · {new Date(row.createdAt).toLocaleString()}
                  </p>
                </div>
                {!row.isRead && (
                  <button
                    type="button"
                    onClick={() => void markRead(row.id)}
                    className="text-[10px] border border-primary/40 rounded px-2 py-1 text-primary hover:bg-primary/15 transition-colors shrink-0 inline-flex items-center gap-1"
                  >
                    <CheckCheck className="h-3 w-3" />
                    {t("Прочитано")}
                  </button>
                )}
              </div>
            </motion.div>
          ))}
          {rows.length === 0 && (
            <p className="text-xs font-mono text-muted-foreground py-6 text-center">
              {t("Уведомлений пока нет.")}
            </p>
          )}
        </div>
      </div>
    </Layout>
  );
}
