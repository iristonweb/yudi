import { useEffect, useState } from "react";
import Layout from "@/components/layout";
import { apiFetch } from "@/lib/http";

type NotificationRow = {
  id: number;
  channel: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
};

export default function NotificationsPage() {
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadRows = async () => {
    try {
      const payload = await apiFetch<{ notifications: NotificationRow[] }>(
        "/v1/notifications?limit=50",
      );
      setRows(payload.notifications);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load notifications");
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
      setError(err instanceof Error ? err.message : "Could not mark notification as read");
    }
  };

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="hud-panel p-5">
          <h1 className="text-2xl font-bold tracking-tight">Notifications</h1>
          <p className="text-xs font-mono text-muted-foreground mt-2">
            In-app and email event stream for trades, wallet, support, and security actions.
          </p>
        </div>
        {error && (
          <div className="border border-destructive/30 bg-destructive/10 rounded p-3 text-sm">
            {error}
          </div>
        )}
        <div className="market-panel p-4 space-y-2">
          {rows.map((row) => (
            <div
              key={row.id}
              className={`rounded border p-3 text-xs font-mono ${
                row.isRead ? "border-border/60 bg-background/40" : "border-primary/30 bg-primary/5"
              }`}
            >
              <div className="flex justify-between items-start gap-3">
                <div>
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
                    className="text-[10px] border border-primary/40 rounded px-2 py-1"
                  >
                    Mark read
                  </button>
                )}
              </div>
            </div>
          ))}
          {rows.length === 0 && (
            <p className="text-xs font-mono text-muted-foreground">No notifications yet.</p>
          )}
        </div>
      </div>
    </Layout>
  );
}
