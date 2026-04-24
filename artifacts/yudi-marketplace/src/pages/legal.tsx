import { useEffect, useState } from "react";
import Layout from "@/components/layout";
import { apiFetch } from "@/lib/http";

type LegalDocument = {
  slug: string;
  title: string;
  version: string;
  content: string;
};

export default function LegalPage() {
  const [docs, setDocs] = useState<LegalDocument[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const payload = await apiFetch<{ documents: LegalDocument[] }>(
          "/v1/legal/documents",
        );
        setDocs(payload.documents);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load legal documents");
      }
    })();
  }, []);

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="hud-panel p-5">
          <h1 className="text-2xl font-bold tracking-tight">Legal & Policies</h1>
          <p className="text-xs font-mono text-muted-foreground mt-2">
            Privacy, terms, refund, and cookie policies currently active in marketplace.
          </p>
        </div>
        {error && (
          <div className="border border-destructive/30 bg-destructive/10 rounded p-3 text-sm">
            {error}
          </div>
        )}
        <div className="space-y-3">
          {docs.map((doc) => (
            <article key={doc.slug} className="market-panel p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold">{doc.title}</h2>
                <span className="text-xs font-mono text-muted-foreground">
                  {doc.version}
                </span>
              </div>
              <p className="text-sm text-muted-foreground mt-2">{doc.content}</p>
            </article>
          ))}
        </div>
      </div>
    </Layout>
  );
}
