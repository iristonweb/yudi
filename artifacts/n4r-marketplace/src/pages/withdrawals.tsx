import { useState } from "react";
import { useListWithdrawals } from "@workspace/api-client-react";
import Layout from "@/components/layout";

const STATUS_COLORS: Record<string, string> = {
  queued: "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
  processing: "text-blue-400 bg-blue-400/10 border-blue-400/20",
  sent: "text-cyan-400 bg-cyan-400/10 border-cyan-400/20",
  completed: "text-emerald-400 bg-emerald-400/10 border-emerald-400/20",
  failed: "text-red-500 bg-red-500/10 border-red-500/20",
  sla_breached: "text-orange-500 bg-orange-500/10 border-orange-500/20",
  compensated: "text-purple-400 bg-purple-400/10 border-purple-400/20",
};

function SlaTimer({ deadline }: { deadline: string }) {
  const remaining = new Date(deadline).getTime() - Date.now();
  if (remaining <= 0) {
    return <span className="text-red-500 text-xs font-mono">Expired</span>;
  }

  const minutes = Math.floor(remaining / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);

  return (
    <span className="text-xs font-mono text-muted-foreground">
      SLA: {minutes}m {seconds}s
    </span>
  );
}

export default function Withdrawals() {
  const [statusFilter] = useState<string | undefined>(undefined);
  const { data, isLoading } = useListWithdrawals(
    statusFilter ? { status: statusFilter as "queued" | "processing" | "sent" | "completed" | "failed" | "sla_breached" | "compensated", limit: 20, offset: 0 } : { limit: 20, offset: 0 }
  );

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Withdrawals</h1>
            <p className="text-sm text-muted-foreground font-mono mt-1">
              SLA-tracked withdrawal requests — 30 min window
            </p>
          </div>
          {data && (
            <span className="text-sm font-mono text-muted-foreground">
              {data.total} total
            </span>
          )}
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

        {data && data.withdrawals.length === 0 && (
          <div className="bg-card border border-border rounded-lg p-12 text-center">
            <p className="text-muted-foreground font-mono text-sm">
              No withdrawal requests yet.
            </p>
          </div>
        )}

        {data && data.withdrawals.length > 0 && (
          <div className="space-y-2">
            {data.withdrawals.map((w) => (
              <div
                key={w.id}
                className="bg-card border border-border rounded-lg p-4"
                data-testid={`withdrawal-row-${w.id}`}
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-3">
                      <p className="font-mono text-sm">Withdrawal #{w.id}</p>
                      {w.slaBreached && (
                        <span className="text-xs font-mono text-orange-500 bg-orange-500/10 border border-orange-500/20 px-2 py-0.5 rounded">
                          SLA BREACHED
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <p className="text-xs text-muted-foreground font-mono">
                        Item #{w.itemId}
                      </p>
                      <SlaTimer deadline={w.slaDeadlineAt} />
                    </div>
                    {w.compensationAmount && (
                      <p className="text-xs font-mono text-purple-400">
                        Compensation: ${w.compensationAmount.toFixed(2)}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`text-xs font-mono px-2 py-1 rounded border ${
                        STATUS_COLORS[w.status] ??
                        "text-muted-foreground bg-muted/10 border-border"
                      }`}
                    >
                      {w.status.replace("_", " ")}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Layout>
  );
}
