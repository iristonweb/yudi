import { useEffect, useState } from "react";
import Layout from "@/components/layout";
import { useI18n } from "@/lib/i18n";
import { apiFetch } from "@/lib/http";

type SupportTicket = {
  id: number;
  subject: string;
  description: string;
  status: string;
  priority: string;
  createdAt: string;
};

type FaqItem = {
  id: string;
  question: string;
  answer: string;
};

export default function SupportPage() {
  const { t } = useI18n();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [faq, setFaq] = useState<FaqItem[]>([]);
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("normal");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadSupport = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ticketRes, faqRes] = await Promise.all([
        apiFetch<{ tickets: SupportTicket[] }>("/v1/support/tickets"),
        apiFetch<{ faq: FaqItem[] }>("/v1/support/faq"),
      ]);
      setTickets(ticketRes.tickets);
      setFaq(faqRes.faq);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load support data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSupport();
  }, []);

  const createTicket = async () => {
    setError(null);
    try {
      await apiFetch("/v1/support/tickets", {
        method: "POST",
        body: JSON.stringify({ subject, description, priority }),
      });
      setSubject("");
      setDescription("");
      await loadSupport();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create ticket");
    }
  };

  return (
    <Layout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="hud-panel p-5">
          <h1 className="text-2xl font-bold tracking-tight">{t("Support Center")}</h1>
          <p className="text-xs font-mono text-muted-foreground mt-2">
            Create tickets, review status, and use FAQ quick answers.
          </p>
        </div>
        {error && (
          <div className="border border-destructive/30 bg-destructive/10 rounded p-3 text-sm">
            {error}
          </div>
        )}
        <div className="market-panel p-4 space-y-3">
          <h2 className="font-semibold">{t("Create Ticket")}</h2>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={t("Subject")}
            className="w-full bg-background border border-border rounded px-3 py-2 text-sm"
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t("Describe your issue")}
            className="w-full bg-background border border-border rounded px-3 py-2 text-sm min-h-28"
          />
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className="w-full bg-background border border-border rounded px-3 py-2 text-sm"
          >
            <option value="low">{t("low")}</option>
            <option value="normal">{t("normal")}</option>
            <option value="high">{t("high")}</option>
            <option value="urgent">{t("urgent")}</option>
          </select>
          <button
            type="button"
            onClick={() => void createTicket()}
            className="w-full bg-primary text-primary-foreground rounded py-2"
          >
            Submit Ticket
          </button>
        </div>
        <div className="grid md:grid-cols-2 gap-4">
          <div className="market-panel p-4">
            <h2 className="font-semibold mb-3">{t("My Tickets")}</h2>
            <div className="space-y-2">
              {loading && <p className="text-xs font-mono text-muted-foreground">{t("Loading...")}</p>}
              {!loading &&
                tickets.map((ticket) => (
                  <div key={ticket.id} className="border border-border/70 rounded p-3 text-xs font-mono">
                    <p className="font-semibold">{ticket.subject}</p>
                    <p className="text-muted-foreground mt-1">
                      {ticket.status} / {ticket.priority}
                    </p>
                  </div>
                ))}
              {!loading && tickets.length === 0 && (
                <p className="text-xs font-mono text-muted-foreground">{t("No tickets yet.")}</p>
              )}
            </div>
          </div>
          <div className="market-panel p-4">
            <h2 className="font-semibold mb-3">{t("FAQ")}</h2>
            <div className="space-y-2">
              {faq.map((item) => (
                <div key={item.id} className="border border-border/70 rounded p-3 text-xs font-mono">
                  <p className="font-semibold">{item.question}</p>
                  <p className="text-muted-foreground mt-1">{item.answer}</p>
                </div>
              ))}
              {faq.length === 0 && (
                <p className="text-xs font-mono text-muted-foreground">{t("FAQ is empty.")}</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
