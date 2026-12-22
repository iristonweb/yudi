import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Activity,
  Bot,
  Coins,
  Database,
  LifeBuoy,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import Layout from "@/components/layout";
import { ApiError, getGetMeQueryKey, useGetMe } from "@workspace/api-client-react";
import { apiFetch } from "@/lib/http";
import { hasStoredAuthToken } from "@/lib/auth";
import { currentLang, useI18n } from "@/lib/i18n";
import { toast } from "@/hooks/use-toast";

/* ────────────────────────────── types ────────────────────────────── */

type LaneHealth = {
  lane: "bot" | "p2p";
  total: number;
  completed: number;
  expired: number;
  failed: number;
  deadLetter: number;
  fillRate: number | null;
  timeoutRate: number | null;
};

type AdminDashboard = {
  openRiskFlags: number;
  queuedPayouts: number;
  openSupportTickets: number;
  queuedExecutionJobs: number;
  laneHealth: LaneHealth[];
};

type OpsMetrics = {
  timestamp: string;
  trades: { total?: number; completed24h?: number };
  withdrawals: { queued?: number; overdue?: number };
  execution: { queued?: number; deadLetter?: number };
  risk: { open?: number };
  payouts: { queued?: number };
  support: { open?: number };
  http: { requests5xx?: number };
};

type QueueJob = {
  id: number;
  type: string;
  status: string;
  tradeId: number | null;
  withdrawalId: number | null;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  nextRunAt: string;
};

type RiskFlag = {
  id: number;
  userId: number;
  tradeId: number | null;
  reasonCode: string;
  severity: string;
  status: string;
  signalValue: string | null;
  createdAt: string;
};

type BotPoolItem = {
  id: number;
  marketHashName: string;
  iconUrl: string | null;
  condition: string | null;
  float: number | null;
  status: string;
  marketBasePrice: number | null;
  updatedAt: string;
};

/* ─────────────────────────── small helpers ───────────────────────── */

const locale = () => (currentLang() === "en" ? "en-US" : "ru-RU");

const errorText = (err: unknown, fallback: string): string => {
  if (err instanceof ApiError && err.data && typeof err.data === "object") {
    const data = err.data as { message?: unknown; error?: unknown };
    if (typeof data.message === "string" && data.message.trim()) return data.message;
    if (typeof data.error === "string" && data.error.trim()) return data.error;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
};

const fmtInt = (value: number | null | undefined): string =>
  value == null ? "—" : value.toLocaleString(locale());

const fmtRate = (value: number | null | undefined): string =>
  value == null ? "—" : `${(value * 100).toFixed(1)}%`;

const fmtWhen = (iso: string): string => {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "—";
  return new Date(ts).toLocaleString(locale(), {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const STATUS_BADGE: Record<string, string> = {
  queued: "border-primary/40 bg-primary/10 text-primary",
  processing: "border-amber-400/40 bg-amber-400/10 text-amber-300",
  sent: "border-amber-400/40 bg-amber-400/10 text-amber-300",
  completed: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  done: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  available: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  failed: "border-destructive/40 bg-destructive/10 text-destructive",
  dead_letter: "border-destructive/40 bg-destructive/10 text-destructive",
  withdrawn: "border-destructive/40 bg-destructive/10 text-destructive",
  open: "border-amber-400/40 bg-amber-400/10 text-amber-300",
  resolved: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
};

const STATUS_FALLBACK = "border-border bg-card text-muted-foreground";

const statusBadge = (status: string): string =>
  STATUS_BADGE[status] ?? STATUS_FALLBACK;

/* ───────────────────────── UI micro-components ───────────────────── */

function StatCard({
  label,
  value,
  tone = "default",
  loading,
}: {
  label: string;
  value: string;
  tone?: "default" | "warn" | "bad";
  loading?: boolean;
}) {
  const toneClass =
    tone === "bad"
      ? "text-destructive"
      : tone === "warn"
        ? "text-amber-300"
        : "text-foreground";
  return (
    <div className="market-panel p-4 reveal-rise min-w-0">
      <p className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider truncate">
        {label}
      </p>
      <p className={`text-2xl font-bold font-mono mt-1 ${toneClass}`}>
        {loading ? "…" : value}
      </p>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full bg-card border border-border rounded px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-primary"
      />
    </label>
  );
}

function ActionButton({
  onClick,
  children,
  tone = "primary",
  disabled,
}: {
  onClick: () => void;
  children: React.ReactNode;
  tone?: "primary" | "neutral" | "danger";
  disabled?: boolean;
}) {
  const cls =
    tone === "danger"
      ? "border border-destructive/40 text-destructive hover:bg-destructive/10"
      : tone === "neutral"
        ? "border border-border text-muted-foreground hover:text-foreground hover:border-primary/50"
        : "bg-primary text-primary-foreground cta-glow";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`text-xs font-mono px-3 py-1.5 rounded transition-colors disabled:opacity-50 ${cls}`}
    >
      {children}
    </button>
  );
}

function ConsolePanel({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.4 }}
      className="hud-panel p-5 space-y-4 min-w-0"
    >
      <h2 className="font-bold tracking-tight flex items-center gap-2 text-base">
        <Icon className="h-5 w-5 text-primary" />
        {title}
      </h2>
      {children}
    </motion.section>
  );
}

function DataTable({
  headers,
  rows,
}: {
  headers: string[];
  rows: React.ReactNode[][];
}) {
  return (
    <div className="overflow-x-auto -mx-1 px-1">
      <table className="w-full text-xs font-mono">
        <thead>
          <tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground border-b border-border/70">
            {headers.map((h) => (
              <th key={h} className="py-2 px-2 whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-border/40 hover:bg-primary/5">
              {row}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Td = ({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) => <td className={`py-2 px-2 align-middle ${className}`}>{children}</td>;

/* ────────────────────────────── page ─────────────────────────────── */

export default function AdminPage() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { data: me, isLoading: meLoading } = useGetMe({
    query: {
      queryKey: getGetMeQueryKey(),
      enabled: hasStoredAuthToken(),
      retry: false,
    },
  });

  const isAdmin = !!me?.isAdmin;

  const dashboard = useQuery<AdminDashboard>({
    queryKey: ["admin", "dashboard"],
    queryFn: () => apiFetch<AdminDashboard>("/v1/admin/dashboard"),
    enabled: isAdmin,
    refetchInterval: 30_000,
  });
  const ops = useQuery<OpsMetrics>({
    queryKey: ["admin", "ops-metrics"],
    queryFn: () => apiFetch<OpsMetrics>("/v1/ops/metrics"),
    enabled: isAdmin,
    refetchInterval: 30_000,
  });
  const queue = useQuery<{ jobs: QueueJob[] }>({
    queryKey: ["admin", "queue"],
    queryFn: () => apiFetch<{ jobs: QueueJob[] }>("/v1/admin/queue"),
    enabled: isAdmin,
    refetchInterval: 30_000,
  });
  const flags = useQuery<{ flags: RiskFlag[] }>({
    queryKey: ["admin", "risk-flags"],
    queryFn: () => apiFetch<{ flags: RiskFlag[] }>("/v1/admin/risk-flags"),
    enabled: isAdmin,
  });
  const botPool = useQuery<{
    items: BotPoolItem[];
    summary: { total: number; available: number };
  }>({
    queryKey: ["admin", "bot-pool"],
    queryFn: () =>
      apiFetch<{ items: BotPoolItem[]; summary: { total: number; available: number } }>(
        "/v1/admin/bot-pool",
      ),
    enabled: isAdmin,
  });

  // ── form state ──
  const [executorLimit, setExecutorLimit] = useState("20");
  const [sweeperLimit, setSweeperLimit] = useState("200");
  const [catalogPages, setCatalogPages] = useState("30");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [tradeId, setTradeId] = useState("");
  const [tradeOfferId, setTradeOfferId] = useState("");
  const [withdrawalId, setWithdrawalId] = useState("");
  const [withdrawalOfferId, setWithdrawalOfferId] = useState("");
  const [payoutId, setPayoutId] = useState("");
  const [payoutAction, setPayoutAction] = useState<"approve" | "reject">("approve");
  const [payoutNote, setPayoutNote] = useState("");
  const [reviewId, setReviewId] = useState("");
  const [reviewAction, setReviewAction] = useState<"approve" | "reject">("approve");
  const [reviewNote, setReviewNote] = useState("");
  const [ticketId, setTicketId] = useState("");
  const [assignee, setAssignee] = useState("support-operator-eu");
  const [poolItemId, setPoolItemId] = useState("");
  const [busy, setBusy] = useState(false);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin"] });
  };

  const runAction = async (fn: () => Promise<unknown>, okTitle: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await fn();
      toast({
        title: okTitle,
        description: JSON.stringify(result).slice(0, 220),
      });
      invalidateAll();
    } catch (err) {
      toast({
        title: t("Операция не удалась"),
        description: errorText(err, t("Смотрите консоль сервера")),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const post =
    (path: string, body?: unknown) =>
    (): Promise<unknown> =>
      apiFetch(`/v1/admin/${path}`, {
        method: "POST",
        body: body === undefined ? undefined : JSON.stringify(body),
      });

  const requireInt = (value: string): number | null => {
    const parsed = parseInt(value, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  };

  const invalidId = (value: string): boolean => requireInt(value) == null;

  const botPoolPreview = useMemo(
    () => (botPool.data?.items ?? []).slice(0, 50),
    [botPool.data],
  );

  return (
    <Layout>
      <div className="space-y-8">
        {/* ===== Header ===== */}
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="hud-panel yudi-particles p-6 md:p-8 relative overflow-hidden"
        >
          <p className="text-xs font-mono text-primary uppercase tracking-[0.32em] mb-2">
            YUDI ADMIN CONSOLE
          </p>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight flex items-center gap-3">
            <ShieldCheck className="h-7 w-7 text-primary" />
            {t("Пульт управления ареной")}
          </h1>
          <p className="text-xs font-mono text-muted-foreground mt-2">
            {t(
              "Dashboard операций, очереди исполнения, риски, выплаты, KYC и пул бота — всё в одном месте.",
            )}
          </p>
          {me && (
            <p className="text-[11px] font-mono text-muted-foreground mt-3">
              {t("Оператор")}:{" "}
              <span className="text-primary">{me.displayName}</span> · steam{" "}
              {me.steamId}
            </p>
          )}
        </motion.section>

        {/* ===== Access gates ===== */}
        {meLoading && (
          <div className="hud-panel p-8 text-center text-sm font-mono text-muted-foreground">
            {t("Загрузка…")}
          </div>
        )}
        {!meLoading && !me && (
          <div className="bg-card border border-border rounded-lg p-12 text-center">
            <ShieldAlert className="h-10 w-10 text-muted-foreground/50 mx-auto mb-4" />
            <p className="text-muted-foreground font-mono text-sm">
              {t("Войдите через Steam, чтобы открыть админ-консоль.")}
            </p>
            <Link href="/auth">
              <button className="mt-5 text-sm font-mono bg-primary text-primary-foreground px-5 py-2 rounded-md cta-glow">
                {t("Подключить Steam")}
              </button>
            </Link>
          </div>
        )}
        {!meLoading && me && !isAdmin && (
          <div className="bg-destructive/10 border border-destructive/25 rounded-lg p-12 text-center">
            <ShieldAlert className="h-10 w-10 text-destructive/70 mx-auto mb-4" />
            <h2 className="text-lg font-bold">
              {t("Доступ только для администраторов")}
            </h2>
            <p className="text-sm font-mono text-muted-foreground mt-2 max-w-lg mx-auto">
              {t(
                "Ваш аккаунт не входит в ADMIN_STEAM_IDS / ADMIN_USER_IDS. Обратитесь к владельцу проекта, чтобы получить доступ.",
              )}
            </p>
          </div>
        )}

        {isAdmin && (
          <>
            {/* ===== Dashboard ===== */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard
                label={t("Открытые риск-флаги")}
                value={fmtInt(dashboard.data?.openRiskFlags)}
                tone={(dashboard.data?.openRiskFlags ?? 0) > 0 ? "warn" : "default"}
                loading={dashboard.isLoading}
              />
              <StatCard
                label={t("Выплаты в очереди")}
                value={fmtInt(dashboard.data?.queuedPayouts)}
                tone={(dashboard.data?.queuedPayouts ?? 0) > 0 ? "warn" : "default"}
                loading={dashboard.isLoading}
              />
              <StatCard
                label={t("Открытые тикеты")}
                value={fmtInt(dashboard.data?.openSupportTickets)}
                loading={dashboard.isLoading}
              />
              <StatCard
                label={t("Задания в очереди")}
                value={fmtInt(dashboard.data?.queuedExecutionJobs)}
                loading={dashboard.isLoading}
              />
            </div>

            {/* ===== Lane health ===== */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(dashboard.data?.laneHealth ?? []).map((lane) => (
                <div key={lane.lane} className="market-panel p-5 scanline-overlay">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold uppercase tracking-wider flex items-center gap-2">
                      <Bot className="h-4 w-4 text-primary" />
                      {lane.lane.toUpperCase()}
                    </p>
                    <span className="text-xs font-mono text-muted-foreground">
                      {t("сделок")}: {fmtInt(lane.total)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 text-center">
                    {[
                      {
                        label: t("fill rate"),
                        value: fmtRate(lane.fillRate),
                        cls: "text-emerald-400",
                      },
                      {
                        label: t("timeout rate"),
                        value: fmtRate(lane.timeoutRate),
                        cls: "text-amber-300",
                      },
                      {
                        label: t("failures"),
                        value: fmtInt(lane.failed),
                        cls: "text-destructive",
                      },
                      {
                        label: t("dead-letter"),
                        value: fmtInt(lane.deadLetter),
                        cls: "text-destructive",
                      },
                    ].map((m) => (
                      <div
                        key={m.label}
                        className="bg-card/60 border border-border/60 rounded p-2"
                      >
                        <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                          {m.label}
                        </p>
                        <p className={`text-sm font-bold font-mono mt-1 ${m.cls}`}>
                          {m.value}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {/* ===== Ops metrics strip ===== */}
            {ops.data && (
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
                {[
                  { label: t("Сделки: всего"), value: ops.data.trades?.total },
                  { label: t("Сделки: 24 ч"), value: ops.data.trades?.completed24h },
                  { label: t("Выводы: в очереди"), value: ops.data.withdrawals?.queued },
                  { label: t("Выводы: просрочены"), value: ops.data.withdrawals?.overdue },
                  {
                    label: t("Пул: мертвые задания"),
                    value: ops.data.execution?.deadLetter,
                  },
                  { label: "HTTP 5xx", value: ops.data.http?.requests5xx },
                ].map((m) => (
                  <div key={m.label} className="market-panel p-3 min-w-0">
                    <p className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider truncate">
                      {m.label}
                    </p>
                    <p className="text-lg font-bold font-mono mt-1">{fmtInt(m.value)}</p>
                  </div>
                ))}
              </div>
            )}

            {/* ===== Operations: runners ===== */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <ConsolePanel icon={Play} title={t("Исполнитель сделок")}>
                <Field
                  label={t("Лимит заданий")}
                  value={executorLimit}
                  onChange={setExecutorLimit}
                  placeholder="20"
                />
                <ActionButton
                  disabled={busy || invalidId(executorLimit)}
                  onClick={() =>
                    void runAction(
                      post("executor/run", { limit: requireInt(executorLimit) ?? 20 }),
                      t("Исполнитель отработал"),
                    )
                  }
                >
                  {t("Запустить цикл")}
                </ActionButton>
              </ConsolePanel>

              <ConsolePanel icon={RefreshCw} title={t("Свипер просрочек")}>
                <Field
                  label={t("Лимит обхода")}
                  value={sweeperLimit}
                  onChange={setSweeperLimit}
                  placeholder="200"
                />
                <ActionButton
                  disabled={busy || invalidId(sweeperLimit)}
                  onClick={() =>
                    void runAction(
                      post("sweeper/run", { limit: requireInt(sweeperLimit) ?? 200 }),
                      t("Свипер отработал"),
                    )
                  }
                >
                  {t("Запустить свип")}
                </ActionButton>
                <p className="text-[11px] font-mono text-muted-foreground">
                  {t(
                    "Истекает просроченные сделки, возвращает рефанды, сверяет офферы со Steam.",
                  )}
                </p>
              </ConsolePanel>

              <ConsolePanel icon={Database} title={t("Синк каталога Steam")}>
                <div className="grid grid-cols-2 gap-2">
                  <Field
                    label={t("Страниц")}
                    value={catalogPages}
                    onChange={setCatalogPages}
                    placeholder="30"
                  />
                  <Field
                    label={t("Поиск (пусто = всё)")}
                    value={catalogQuery}
                    onChange={setCatalogQuery}
                  />
                </div>
                <ActionButton
                  disabled={busy || invalidId(catalogPages)}
                  onClick={() =>
                    void runAction(
                      post("catalog/sync", {
                        count: 100,
                        maxPages: requireInt(catalogPages) ?? 30,
                        query: catalogQuery.trim(),
                      }),
                      t("Каталог синхронизирован"),
                    )
                  }
                >
                  {t("Синхронизировать каталог")}
                </ActionButton>
              </ConsolePanel>
            </div>

            {/* ===== Trade & withdrawal ops ===== */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <ConsolePanel icon={Activity} title={t("Операции со сделкой")}>
                <div className="grid grid-cols-2 gap-2">
                  <Field
                    label="Trade ID"
                    value={tradeId}
                    onChange={setTradeId}
                    placeholder="123"
                  />
                  <Field
                    label="Steam offer ID"
                    value={tradeOfferId}
                    onChange={setTradeOfferId}
                    placeholder="1234567890"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <ActionButton
                    tone="neutral"
                    disabled={busy || invalidId(tradeId) || !tradeOfferId.trim()}
                    onClick={() =>
                      void runAction(
                        post(`trades/${tradeId}/attach-offer`, {
                          offerId: tradeOfferId.trim(),
                        }),
                        t("Оффер прикреплён к сделке"),
                      )
                    }
                  >
                    {t("Прикрепить оффер")}
                  </ActionButton>
                  <ActionButton
                    tone="neutral"
                    disabled={busy || invalidId(tradeId)}
                    onClick={() =>
                      void runAction(
                        post(`trades/${tradeId}/reconcile`),
                        t("Сверка со Steam выполнена"),
                      )
                    }
                  >
                    {t("Сверить оффер")}
                  </ActionButton>
                  <ActionButton
                    disabled={busy || invalidId(tradeId)}
                    onClick={() =>
                      void runAction(
                        post(`trades/${tradeId}/complete`),
                        t("Сделка завершена вручную"),
                      )
                    }
                  >
                    {t("Завершить принудительно")}
                  </ActionButton>
                </div>
              </ConsolePanel>

              <ConsolePanel icon={Wallet} title={t("Операции с выводом")}>
                <div className="grid grid-cols-2 gap-2">
                  <Field
                    label="Withdrawal ID"
                    value={withdrawalId}
                    onChange={setWithdrawalId}
                    placeholder="45"
                  />
                  <Field
                    label="Steam offer ID"
                    value={withdrawalOfferId}
                    onChange={setWithdrawalOfferId}
                    placeholder="1234567890"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <ActionButton
                    tone="neutral"
                    disabled={busy || invalidId(withdrawalId) || !withdrawalOfferId.trim()}
                    onClick={() =>
                      void runAction(
                        post(`withdrawals/${withdrawalId}/attach-offer`, {
                          offerId: withdrawalOfferId.trim(),
                        }),
                        t("Оффер прикреплён к выводу"),
                      )
                    }
                  >
                    {t("Прикрепить оффер")}
                  </ActionButton>
                  <ActionButton
                    tone="neutral"
                    disabled={busy || invalidId(withdrawalId)}
                    onClick={() =>
                      void runAction(
                        post(`withdrawals/${withdrawalId}/reconcile`),
                        t("Сверка со Steam выполнена"),
                      )
                    }
                  >
                    {t("Сверить оффер")}
                  </ActionButton>
                </div>
              </ConsolePanel>
            </div>

            {/* ===== Payouts / KYC / Support ===== */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <ConsolePanel icon={Coins} title={t("Решение по выплате")}>
                <Field label="Payout ID" value={payoutId} onChange={setPayoutId} placeholder="12" />
                <Field label={t("Комментарий")} value={payoutNote} onChange={setPayoutNote} />
                <div className="flex gap-2">
                  {(["approve", "reject"] as const).map((action) => (
                    <button
                      key={action}
                      type="button"
                      onClick={() => setPayoutAction(action)}
                      className={`text-xs font-mono px-3 py-1.5 rounded border transition-colors ${
                        payoutAction === action
                          ? action === "approve"
                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/40"
                            : "bg-destructive/15 text-destructive border-destructive/40"
                          : "bg-card text-muted-foreground border-border hover:border-primary/50"
                      }`}
                    >
                      {action === "approve" ? t("Одобрить") : t("Отклонить")}
                    </button>
                  ))}
                </div>
                <ActionButton
                  disabled={busy || invalidId(payoutId)}
                  onClick={() =>
                    void runAction(
                      post(`payouts/${payoutId}/decision`, {
                        action: payoutAction,
                        note: payoutNote.trim(),
                      }),
                      t("Решение по выплате сохранено"),
                    )
                  }
                >
                  {t("Применить решение")}
                </ActionButton>
              </ConsolePanel>

              <ConsolePanel icon={ShieldCheck} title={t("Решение по KYC")}>
                <Field
                  label="KYC Review ID"
                  value={reviewId}
                  onChange={setReviewId}
                  placeholder="7"
                />
                <Field label={t("Комментарий")} value={reviewNote} onChange={setReviewNote} />
                <div className="flex gap-2">
                  {(["approve", "reject"] as const).map((action) => (
                    <button
                      key={action}
                      type="button"
                      onClick={() => setReviewAction(action)}
                      className={`text-xs font-mono px-3 py-1.5 rounded border transition-colors ${
                        reviewAction === action
                          ? action === "approve"
                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/40"
                            : "bg-destructive/15 text-destructive border-destructive/40"
                          : "bg-card text-muted-foreground border-border hover:border-primary/50"
                      }`}
                    >
                      {action === "approve" ? t("Одобрить") : t("Отклонить")}
                    </button>
                  ))}
                </div>
                <ActionButton
                  disabled={busy || invalidId(reviewId)}
                  onClick={() =>
                    void runAction(
                      post(`kyc/${reviewId}/decision`, {
                        action: reviewAction,
                        note: reviewNote.trim(),
                      }),
                      t("Решение по KYC сохранено"),
                    )
                  }
                >
                  {t("Применить решение")}
                </ActionButton>
              </ConsolePanel>

              <ConsolePanel icon={LifeBuoy} title={t("Назначить тикет")}>
                <Field
                  label="Ticket ID"
                  value={ticketId}
                  onChange={setTicketId}
                  placeholder="33"
                />
                <Field
                  label={t("Исполнитель")}
                  value={assignee}
                  onChange={setAssignee}
                  placeholder="support-operator-eu"
                />
                <ActionButton
                  disabled={busy || invalidId(ticketId) || !assignee.trim()}
                  onClick={() =>
                    void runAction(
                      post(`support/${ticketId}/assign`, { assignee: assignee.trim() }),
                      t("Тикет назначен"),
                    )
                  }
                >
                  {t("Назначить")}
                </ActionButton>
              </ConsolePanel>
            </div>

            {/* ===== Risk flags ===== */}
            <ConsolePanel icon={ShieldAlert} title={t("Открытые риск-флаги")}>
              {(flags.data?.flags ?? []).length === 0 ? (
                <p className="text-xs font-mono text-muted-foreground">
                  {t("Флагов нет — риск-движок чист.")}
                </p>
              ) : (
                <DataTable
                  headers={[
                    "ID",
                    t("Причина"),
                    t("Серьёзность"),
                    t("Пользователь"),
                    t("Сделка"),
                    t("Создан"),
                    "",
                  ]}
                  rows={(flags.data?.flags ?? []).map((flag) => [
                    <Td key="id">#{flag.id}</Td>,
                    <Td key="reason" className="max-w-[220px] truncate">
                      {flag.reasonCode}
                    </Td>,
                    <Td key="severity">
                      <span
                        className={`px-1.5 py-0.5 rounded border ${statusBadge(flag.severity)}`}
                      >
                        {flag.severity}
                      </span>
                    </Td>,
                    <Td key="user">{flag.userId}</Td>,
                    <Td key="trade">{flag.tradeId ?? "—"}</Td>,
                    <Td key="created" className="whitespace-nowrap">
                      {fmtWhen(flag.createdAt)}
                    </Td>,
                    <Td key="act">
                      <ActionButton
                        tone="neutral"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            post(`risk-flags/${flag.id}/resolve`, {
                              note: "resolved from console",
                            }),
                            t("Флаг закрыт"),
                          )
                        }
                      >
                        {t("Закрыть")}
                      </ActionButton>
                    </Td>,
                  ])}
                />
              )}
            </ConsolePanel>

            {/* ===== Execution queue ===== */}
            <ConsolePanel icon={Activity} title={t("Очередь исполнения (последние 100)")}>
              {(queue.data?.jobs ?? []).length === 0 ? (
                <p className="text-xs font-mono text-muted-foreground">
                  {t("Очередь пуста.")}
                </p>
              ) : (
                <DataTable
                  headers={[
                    "ID",
                    t("Тип"),
                    t("Статус"),
                    t("Сделка"),
                    t("Вывод"),
                    t("Попытки"),
                    t("Ошибка"),
                    t("Запуск"),
                  ]}
                  rows={(queue.data?.jobs ?? []).map((job) => [
                    <Td key="id">#{job.id}</Td>,
                    <Td key="type">{job.type}</Td>,
                    <Td key="status">
                      <span className={`px-1.5 py-0.5 rounded border ${statusBadge(job.status)}`}>
                        {job.status}
                      </span>
                    </Td>,
                    <Td key="trade">{job.tradeId ?? "—"}</Td>,
                    <Td key="wd">{job.withdrawalId ?? "—"}</Td>,
                    <Td key="att" className="whitespace-nowrap">
                      {job.attempts}/{job.maxAttempts}
                    </Td>,
                    <Td key="err" className="max-w-[260px] truncate text-destructive">
                      {job.lastError ?? "—"}
                    </Td>,
                    <Td key="next" className="whitespace-nowrap">
                      {fmtWhen(job.nextRunAt)}
                    </Td>,
                  ])}
                />
              )}
            </ConsolePanel>

            {/* ===== Bot pool ===== */}
            <ConsolePanel icon={Bot} title={t("Пул ликвидности бота")}>
              <div className="flex flex-wrap items-end gap-3">
                <span className="text-xs font-mono border border-border rounded px-2 py-1 bg-card">
                  {t("всего")}:{" "}
                  <b className="text-foreground">{fmtInt(botPool.data?.summary.total)}</b>
                </span>
                <span className="text-xs font-mono border border-emerald-500/40 rounded px-2 py-1 bg-emerald-500/10 text-emerald-400">
                  {t("доступно")}: <b>{fmtInt(botPool.data?.summary.available)}</b>
                </span>
                <span className="flex-1" />
                <div className="w-40">
                  <Field
                    label="Item ID"
                    value={poolItemId}
                    onChange={setPoolItemId}
                    placeholder="890"
                  />
                </div>
                <ActionButton
                  tone="neutral"
                  disabled={busy || invalidId(poolItemId)}
                  onClick={() =>
                    void runAction(
                      post(`bot-pool/${poolItemId}/add`),
                      t("Предмет добавлен в пул бота"),
                    )
                  }
                >
                  {t("В пул")}
                </ActionButton>
                <ActionButton
                  tone="danger"
                  disabled={busy || invalidId(poolItemId)}
                  onClick={() =>
                    void runAction(
                      post(`bot-pool/${poolItemId}/retire`),
                      t("Предмет выведен из пула"),
                    )
                  }
                >
                  {t("Из пула")}
                </ActionButton>
              </div>
              {botPoolPreview.length === 0 ? (
                <p className="text-xs font-mono text-muted-foreground">
                  {t("Пул пуст — добавьте предметы из каталога.")}
                </p>
              ) : (
                <DataTable
                  headers={[
                    "ID",
                    t("Предмет"),
                    t("Износ"),
                    "Float",
                    t("Статус"),
                    t("Базовая цена"),
                    t("Обновлён"),
                  ]}
                  rows={botPoolPreview.map((item) => [
                    <Td key="id">#{item.id}</Td>,
                    <Td key="name" className="max-w-[240px] truncate">
                      {item.marketHashName}
                    </Td>,
                    <Td key="cond">{item.condition ?? "—"}</Td>,
                    <Td key="float">{item.float != null ? item.float.toFixed(4) : "—"}</Td>,
                    <Td key="status">
                      <span className={`px-1.5 py-0.5 rounded border ${statusBadge(item.status)}`}>
                        {item.status}
                      </span>
                    </Td>,
                    <Td key="price" className="whitespace-nowrap">
                      {item.marketBasePrice != null
                        ? `$${item.marketBasePrice.toFixed(2)}`
                        : "—"}
                    </Td>,
                    <Td key="upd" className="whitespace-nowrap">
                      {fmtWhen(item.updatedAt)}
                    </Td>,
                  ])}
                />
              )}
            </ConsolePanel>
          </>
        )}
      </div>
    </Layout>
  );
}
