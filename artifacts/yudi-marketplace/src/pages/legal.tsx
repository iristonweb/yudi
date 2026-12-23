import { useEffect, useState } from "react";
import Layout from "@/components/layout";
import { apiFetch } from "@/lib/http";
import { useI18n } from "@/lib/i18n";

type LegalDocument = {
  slug: string;
  title: string;
  version: string;
  content: string;
};

export default function LegalPage() {
  const { t } = useI18n();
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
        setError(err instanceof Error ? err.message : t("Не удалось загрузить документы."));
      }
    })();
  }, [t]);

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="hud-panel p-5">
          <h1 className="text-2xl font-bold tracking-tight">{t("Право и политики")}</h1>
          <p className="text-xs font-mono text-muted-foreground mt-2">
            {t("Конфиденциальность, условия, возвраты и cookie-политики, действующие на маркетплейсе.")}
          </p>
        </div>
        {error && (
          <div className="border border-destructive/30 bg-destructive/10 rounded p-3 text-sm">
            {error}
          </div>
        )}
        {docs.length === 0 && !error && (
          <div className="market-panel p-4 text-sm font-mono text-muted-foreground">
            {t("Документы пока не опубликованы.")}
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
