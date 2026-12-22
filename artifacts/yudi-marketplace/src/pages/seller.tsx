import { useEffect, useState } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { Tags, Pencil, Check, X, PackageOpen } from "lucide-react";
import Layout from "@/components/layout";
import { apiFetch } from "@/lib/http";
import { formatPriceUsd } from "@/hooks/use-market-data";
import { useI18n } from "@/lib/i18n";

type SellerItem = {
  id: number;
  marketHashName: string;
  status: string;
  listedPrice: number | null;
  patternIndex: number | null;
  stickers: string[];
};

const STATUS_BADGE: Record<string, string> = {
  available: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  reserved: "border-amber-400/40 bg-amber-400/10 text-amber-300",
  in_trade: "border-amber-400/40 bg-amber-400/10 text-amber-300",
  sold: "border-border bg-muted/20 text-muted-foreground",
  withdrawn: "border-border bg-muted/20 text-muted-foreground",
};

export default function SellerPage() {
  const { t } = useI18n();
  const [items, setItems] = useState<SellerItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [priceDraft, setPriceDraft] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiFetch<{ items: SellerItem[] }>(
        "/v1/items/seller/my-listings",
      );
      setItems(response.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Не удалось загрузить листинги"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const relist = async (itemId: number, listedPrice: number) => {
    setBusyId(itemId);
    setError(null);
    try {
      await apiFetch(`/v1/items/seller/listings/${itemId}`, {
        method: "PATCH",
        body: JSON.stringify({ listedPrice }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Не удалось обновить листинг"));
    } finally {
      setBusyId(null);
      setEditingId(null);
    }
  };

  const delist = async (itemId: number) => {
    setBusyId(itemId);
    setError(null);
    try {
      await apiFetch(`/v1/items/seller/listings/${itemId}/delist`, { method: "POST" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Не удалось снять с продажи"));
    } finally {
      setBusyId(null);
    }
  };

  const startEdit = (item: SellerItem) => {
    setEditingId(item.id);
    setPriceDraft(item.listedPrice != null ? item.listedPrice.toFixed(2) : "");
  };

  const commitEdit = (item: SellerItem) => {
    const price = Number(priceDraft.replace(",", "."));
    if (!Number.isFinite(price) || price <= 0) {
      setError(t("Введите корректную цену (положительное число)"));
      return;
    }
    void relist(item.id, price);
  };

  return (
    <Layout>
      <div className="max-w-5xl mx-auto space-y-5">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="hud-panel yudi-particles p-5 relative overflow-hidden"
        >
          <p className="text-xs font-mono text-primary uppercase tracking-[0.32em] mb-2">
            YUDI SELLER HUB
          </p>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-3">
            <Tags className="h-6 w-6 text-primary" />
            {t("Панель продавца")}
          </h1>
          <p className="text-xs font-mono text-muted-foreground mt-2">
            {t("Управляйте листингами, меняйте цены и снимайте предметы с продажи мгновенно.")}
          </p>
        </motion.div>

        {error && (
          <div className="border border-destructive/30 bg-destructive/10 p-3 rounded text-sm text-destructive font-mono">
            {error}
          </div>
        )}

        <div className="market-panel p-4">
          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-16 bg-card border border-border rounded animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item, idx) => (
                <motion.div
                  key={item.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(idx * 0.04, 0.3), duration: 0.3 }}
                  className="border border-border/70 rounded p-3 space-y-2 hover:border-primary/35 transition-colors"
                >
                  <div className="flex items-center justify-between gap-4 flex-wrap">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm truncate">
                        {item.marketHashName}
                      </p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                            STATUS_BADGE[item.status] ??
                            "border-border bg-card text-muted-foreground"
                          }`}
                        >
                          {item.status}
                        </span>
                        <span className="text-xs font-mono text-muted-foreground">
                          Pattern: {item.patternIndex ?? "—"}
                        </span>
                      </div>
                    </div>
                    <div className="text-right">
                      {editingId === item.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            value={priceDraft}
                            onChange={(e) => setPriceDraft(e.target.value)}
                            autoFocus
                            inputMode="decimal"
                            className="w-24 bg-card border border-primary/50 rounded px-2 py-1 text-sm font-mono focus:outline-none"
                            aria-label={t("Новая цена")}
                          />
                          <button
                            type="button"
                            onClick={() => commitEdit(item)}
                            disabled={busyId === item.id}
                            className="p-1.5 rounded border border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 transition-colors disabled:opacity-50"
                            aria-label={t("Сохранить")}
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="p-1.5 rounded border border-border text-muted-foreground hover:text-foreground transition-colors"
                            aria-label={t("Отмена")}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <p className="text-sm font-mono font-bold text-primary">
                          {item.listedPrice != null
                            ? formatPriceUsd(item.listedPrice)
                            : "—"}
                        </p>
                      )}
                    </div>
                  </div>
                  {editingId !== item.id && (
                    <div className="flex gap-2">
                      <button
                        className="px-3 py-1 text-xs font-mono rounded border border-primary/40 text-primary hover:bg-primary/15 transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
                        onClick={() => startEdit(item)}
                        disabled={busyId === item.id}
                      >
                        <Pencil className="h-3 w-3" />
                        {t("Изменить цену")}
                      </button>
                      <button
                        className="px-3 py-1 text-xs font-mono rounded border border-border text-muted-foreground hover:text-destructive hover:border-destructive/40 transition-colors disabled:opacity-50"
                        onClick={() => void delist(item.id)}
                        disabled={busyId === item.id}
                      >
                        {t("Снять с продажи")}
                      </button>
                    </div>
                  )}
                </motion.div>
              ))}
              {items.length === 0 && (
                <div className="py-10 text-center">
                  <PackageOpen className="h-8 w-8 text-muted-foreground/50 mx-auto mb-3" />
                  <p className="text-sm font-mono text-muted-foreground">
                    {t(
                      "Листингов пока нет — синхронизируйте инвентарь и выставите предметы.",
                    )}
                  </p>
                  <Link href="/inventory">
                    <button className="mt-4 text-sm font-mono bg-primary text-primary-foreground px-4 py-2 rounded-md cta-glow">
                      {t("Открыть инвентарь")}
                    </button>
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
