import { useEffect, useState, type ReactNode } from "react";
import { Link } from "wouter";
import Layout from "@/components/layout";
import {
  ApiError,
  assignSupportTicketByAdmin,
  completeTradeByAdmin,
  decideKycReview,
  decidePayoutRequest,
  getAdminDashboard,
  getAdminQueue,
  getOpsMetrics,
  listAdminRiskFlags,
  resolveRiskFlagByAdmin,
  runAdminExecutor,
  syncSteamCatalogByAdmin,
  type GetAdminDashboardQueryResult,
  type GetAdminQueueQueryResult,
  type GetOpsMetricsQueryResult,
  type ListAdminRiskFlagsQueryResult,
} from "@workspace/api-client-react";

export default function AdminPage() {
  const [dashboard, setDashboard] = useState<GetAdminDashboardQueryResult | null>(null);
  const [metrics, setMetrics] = useState<GetOpsMetricsQueryResult | null>(null);
  const [queue, setQueue] = useState<GetAdminQueueQueryResult["jobs"]>([]);
  const [flags, setFlags] = useState<ListAdminRiskFlagsQueryResult["flags"]>([]);
  const [loading, setLoading] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const [payoutId, setPayoutId] = useState("");
  const [payoutAction, setPayoutAction] = useState<"approve" | "reject">("approve");
  const [payoutNote, setPayoutNote] = useState("");

  const [reviewId, setReviewId] = useState("");
  const [reviewAction, setReviewAction] = useState<"approve" | "reject">("approve");
  const [reviewNote, setReviewNote] = useState("");

  const [flagId, setFlagId] = useState("");
  const [flagNote, setFlagNote] = useState("resolved by admin");

  const [ticketId, setTicketId] = useState("");
  const [assignee, setAssignee] = useState("support-operator-eu");

  const [catalogPages, setCatalogPages] = useState("30");
  const [tradeId, setTradeId] = useState("");

  const clearTransientState = () => {
    setError(null);
    setActionMessage(null);
  };

  const parsePositiveId = (raw: string, label: string): number | null => {
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      setError(`${label} must be a positive integer`);
      return null;
    }
    return parsed;
  };

  const explainAdminError = (err: unknown, fallback: string): string => {
    if (err instanceof ApiError && err.status === 403) {
      return "Admin access required. Sign in with an admin account.";
    }
    return err instanceof Error ? err.message : fallback;
  };

  const loadAdminData = async () => {
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const [d, m, q, r] = await Promise.all([
        getAdminDashboard(),
        getOpsMetrics(),
        getAdminQueue(),
        listAdminRiskFlags(),
      ]);
      setDashboard(d);
      setMetrics(m);
      setQueue(q.jobs);
      setFlags(r.flags);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setForbidden(true);
      }
      setError(explainAdminError(err, "Failed to load admin data"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAdminData();
  }, []);

  const runExecutor = async () => {
    if (!window.confirm("Run executor now? This can process queued jobs immediately.")) {
      return;
    }
    clearTransientState();
    try {
      const result = await runAdminExecutor({ limit: 50 });
      setActionMessage(`Executor processed ${result.processed} jobs.`);
      await loadAdminData();
    } catch (err) {
      setError(explainAdminError(err, "Executor run failed"));
    }
  };

  const submitPayoutDecision = async () => {
    const parsedId = parsePositiveId(payoutId, "Payout ID");
    if (!parsedId) return;
    if (!payoutNote.trim()) {
      setError("Payout note is required");
      return;
    }
    if (!window.confirm(`Confirm payout decision: ${payoutAction} #${parsedId}?`)) {
      return;
    }
    clearTransientState();
    try {
      await decidePayoutRequest(parsedId, { action: payoutAction, note: payoutNote.trim() });
      setActionMessage(`Payout #${payoutId} ${payoutAction}d.`);
      await loadAdminData();
    } catch (err) {
      setError(explainAdminError(err, "Payout decision failed"));
    }
  };

  const submitKycDecision = async () => {
    const parsedId = parsePositiveId(reviewId, "Review ID");
    if (!parsedId) return;
    if (!reviewNote.trim()) {
      setError("KYC note is required");
      return;
    }
    if (!window.confirm(`Confirm KYC decision: ${reviewAction} #${parsedId}?`)) {
      return;
    }
    clearTransientState();
    try {
      await decideKycReview(parsedId, { action: reviewAction, note: reviewNote.trim() });
      setActionMessage(`KYC #${reviewId} ${reviewAction}d.`);
      await loadAdminData();
    } catch (err) {
      setError(explainAdminError(err, "KYC decision failed"));
    }
  };

  const resolveFlag = async () => {
    const parsedId = parsePositiveId(flagId, "Flag ID");
    if (!parsedId) return;
    if (!flagNote.trim()) {
      setError("Resolution note is required");
      return;
    }
    clearTransientState();
    try {
      await resolveRiskFlagByAdmin(parsedId, { note: flagNote.trim() });
      setActionMessage(`Risk flag #${flagId} resolved.`);
      await loadAdminData();
    } catch (err) {
      setError(explainAdminError(err, "Risk flag resolution failed"));
    }
  };

  const assignTicket = async () => {
    const parsedId = parsePositiveId(ticketId, "Ticket ID");
    if (!parsedId) return;
    if (!assignee.trim()) {
      setError("Assignee is required");
      return;
    }
    clearTransientState();
    try {
      await assignSupportTicketByAdmin(parsedId, { assignee: assignee.trim() });
      setActionMessage(`Support ticket #${ticketId} assigned to ${assignee}.`);
      await loadAdminData();
    } catch (err) {
      setError(explainAdminError(err, "Support assignment failed"));
    }
  };

  const syncCatalog = async () => {
    const maxPages = Number(catalogPages);
    if (!Number.isInteger(maxPages) || maxPages <= 0) {
      setError("Catalog pages must be a positive integer");
      return;
    }
    if (!window.confirm(`Run Steam catalog sync for up to ${maxPages} pages?`)) {
      return;
    }
    clearTransientState();
    try {
      const result = await syncSteamCatalogByAdmin({ query: "", count: 100, maxPages });
      setActionMessage(`Catalog sync done: ${result.upserted} upserts over ${result.pages} pages.`);
    } catch (err) {
      setError(explainAdminError(err, "Catalog sync failed"));
    }
  };

  const completeTrade = async () => {
    const parsedId = parsePositiveId(tradeId, "Trade ID");
    if (!parsedId) return;
    if (!window.confirm(`Manually complete trade #${parsedId}?`)) {
      return;
    }
    clearTransientState();
    try {
      await completeTradeByAdmin(parsedId);
      setActionMessage(`Trade #${parsedId} marked as completed.`);
      await loadAdminData();
    } catch (err) {
      setError(explainAdminError(err, "Trade completion failed"));
    }
  };

  if (forbidden) {
    return (
      <Layout>
        <div className="max-w-2xl mx-auto">
          <div className="hud-panel p-6 border border-destructive/35 bg-destructive/10 space-y-3">
            <h1 className="text-xl font-bold tracking-tight">Admin access required</h1>
            <p className="text-sm font-mono text-muted-foreground">
              This route is protected by server-side role checks. Sign in with an
              admin account or return to the marketplace.
            </p>
            <div className="flex gap-3">
              <Link href="/auth">
                <button className="px-3 py-2 text-sm rounded border border-primary/40 text-primary">
                  Sign in
                </button>
              </Link>
              <Link href="/">
                <button className="px-3 py-2 text-sm rounded border border-border text-muted-foreground">
                  Back to marketplace
                </button>
              </Link>
            </div>
          </div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="hud-panel p-5 flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Admin Console (Minimal)</h1>
            <p className="text-xs font-mono text-muted-foreground mt-2">
              Queue health, moderation actions, payouts, KYC, support assignment and catalog sync.
            </p>
          </div>
          <button
            className="px-3 py-2 text-xs rounded border border-primary/40 text-primary"
            onClick={() => void loadAdminData()}
          >
            Refresh
          </button>
        </div>

        {error && (
          <div className="border border-destructive/35 bg-destructive/10 rounded p-3 text-sm">
            {error}
          </div>
        )}
        {actionMessage && (
          <div className="border border-primary/35 bg-primary/10 rounded p-3 text-sm">
            {actionMessage}
          </div>
        )}

        <div className="grid md:grid-cols-4 gap-3">
          <MetricCard label="Open risk flags" value={dashboard?.openRiskFlags} loading={loading} />
          <MetricCard label="Queued payouts" value={dashboard?.queuedPayouts} loading={loading} />
          <MetricCard label="Open support tickets" value={dashboard?.openSupportTickets} loading={loading} />
          <MetricCard label="Queued execution jobs" value={dashboard?.queuedExecutionJobs} loading={loading} />
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <div className="market-panel p-4 space-y-3">
            <h2 className="font-semibold">Operations</h2>
            <p className="text-xs font-mono text-muted-foreground">
              Trades pending: {metrics?.trades.pending ?? "—"} | Dead-letter: {metrics?.execution.deadLetter ?? "—"}
            </p>
            <button className="px-3 py-2 rounded border border-primary/40 text-primary text-sm" onClick={runExecutor}>
              Run executor (limit 50)
            </button>
            <input
              value={tradeId}
              onChange={(e) => setTradeId(e.target.value)}
              className="w-full bg-background border border-border rounded px-3 py-2 text-sm"
              placeholder="Trade ID to complete"
            />
            <button className="px-3 py-2 rounded border border-primary/40 text-primary text-sm" onClick={completeTrade}>
              Complete trade manually
            </button>
            <div className="pt-2 border-t border-border/60">
              <p className="text-xs font-mono text-muted-foreground">
                Metrics timestamp: {metrics?.timestamp ?? "—"}
              </p>
            </div>
          </div>

          <div className="market-panel p-4 space-y-3">
            <h2 className="font-semibold">Catalog Sync</h2>
            <input
              value={catalogPages}
              onChange={(e) => setCatalogPages(e.target.value)}
              className="w-full bg-background border border-border rounded px-3 py-2 text-sm"
              placeholder="Max pages"
            />
            <button className="px-3 py-2 rounded border border-primary/40 text-primary text-sm" onClick={syncCatalog}>
              Sync Steam catalog
            </button>
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <ActionCard title="Payout decision">
            <input value={payoutId} onChange={(e) => setPayoutId(e.target.value)} className="w-full bg-background border border-border rounded px-3 py-2 text-sm" placeholder="Payout ID" />
            <select value={payoutAction} onChange={(e) => setPayoutAction(e.target.value as "approve" | "reject")} className="w-full bg-background border border-border rounded px-3 py-2 text-sm">
              <option value="approve">approve</option>
              <option value="reject">reject</option>
            </select>
            <input value={payoutNote} onChange={(e) => setPayoutNote(e.target.value)} className="w-full bg-background border border-border rounded px-3 py-2 text-sm" placeholder="Note" />
            <button className="px-3 py-2 rounded border border-primary/40 text-primary text-sm" onClick={submitPayoutDecision}>Submit payout decision</button>
          </ActionCard>

          <ActionCard title="KYC decision">
            <input value={reviewId} onChange={(e) => setReviewId(e.target.value)} className="w-full bg-background border border-border rounded px-3 py-2 text-sm" placeholder="Review ID" />
            <select value={reviewAction} onChange={(e) => setReviewAction(e.target.value as "approve" | "reject")} className="w-full bg-background border border-border rounded px-3 py-2 text-sm">
              <option value="approve">approve</option>
              <option value="reject">reject</option>
            </select>
            <input value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} className="w-full bg-background border border-border rounded px-3 py-2 text-sm" placeholder="Note" />
            <button className="px-3 py-2 rounded border border-primary/40 text-primary text-sm" onClick={submitKycDecision}>Submit KYC decision</button>
          </ActionCard>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <ActionCard title="Resolve risk flag">
            <input value={flagId} onChange={(e) => setFlagId(e.target.value)} className="w-full bg-background border border-border rounded px-3 py-2 text-sm" placeholder="Flag ID" />
            <input value={flagNote} onChange={(e) => setFlagNote(e.target.value)} className="w-full bg-background border border-border rounded px-3 py-2 text-sm" placeholder="Resolution note" />
            <button className="px-3 py-2 rounded border border-primary/40 text-primary text-sm" onClick={resolveFlag}>Resolve flag</button>
          </ActionCard>

          <ActionCard title="Assign support ticket">
            <input value={ticketId} onChange={(e) => setTicketId(e.target.value)} className="w-full bg-background border border-border rounded px-3 py-2 text-sm" placeholder="Ticket ID" />
            <input value={assignee} onChange={(e) => setAssignee(e.target.value)} className="w-full bg-background border border-border rounded px-3 py-2 text-sm" placeholder="Assignee" />
            <button className="px-3 py-2 rounded border border-primary/40 text-primary text-sm" onClick={assignTicket}>Assign ticket</button>
          </ActionCard>
        </div>

        <div className="market-panel p-4">
          <h2 className="font-semibold mb-3">Recent queue jobs</h2>
          <div className="space-y-2">
            {queue.slice(0, 12).map((job) => (
              <div key={job.id} className="text-xs font-mono border border-border/60 rounded p-2">
                #{job.id} {job.type} | {job.status} | attempts {job.attempts}/{job.maxAttempts}
                {typeof job.tradeId === "number" ? ` | trade:${job.tradeId}` : ""}
                {typeof job.withdrawalId === "number" ? ` | withdrawal:${job.withdrawalId}` : ""}
                <br />
                nextRunAt: {new Date(job.nextRunAt).toLocaleString()}
                {job.lastError ? ` | lastError: ${job.lastError}` : ""}
              </div>
            ))}
            {queue.length === 0 && <p className="text-xs text-muted-foreground">No jobs found.</p>}
          </div>
        </div>

        <div className="market-panel p-4">
          <h2 className="font-semibold mb-3">Open risk flags</h2>
          <div className="space-y-2">
            {flags.slice(0, 12).map((flag) => (
              <div key={flag.id} className="text-xs font-mono border border-border/60 rounded p-2">
                #{flag.id} user:{flag.userId}
                {typeof flag.tradeId === "number" ? ` trade:${flag.tradeId}` : ""} {flag.reasonCode} (
                {flag.severity}) | status:{flag.status}
                {flag.signalValue ? ` | signal:${flag.signalValue}` : ""}
                <br />
                created: {new Date(flag.createdAt).toLocaleString()}
              </div>
            ))}
            {flags.length === 0 && <p className="text-xs text-muted-foreground">No open risk flags.</p>}
          </div>
        </div>
      </div>
    </Layout>
  );
}

function MetricCard({
  label,
  value,
  loading,
}: {
  label: string;
  value: number | undefined;
  loading: boolean;
}) {
  return (
    <div className="market-panel p-4">
      <p className="text-xs font-mono text-muted-foreground">{label}</p>
      <p className="text-2xl font-bold mt-1">{loading ? "..." : (value ?? "—")}</p>
    </div>
  );
}

function ActionCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="market-panel p-4 space-y-2">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </div>
  );
}
