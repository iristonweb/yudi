import { useEffect, useState } from "react";
import Layout from "@/components/layout";
import { apiFetch } from "@/lib/http";

type SellerItem = {
  id: number;
  marketHashName: string;
  status: string;
  listedPrice: number | null;
  patternIndex: number | null;
  stickers: string[];
};

export default function SellerPage() {
  const [items, setItems] = useState<SellerItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiFetch<{ items: SellerItem[] }>("/v1/items/seller/my-listings");
      setItems(response.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load listings");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const relist = async (itemId: number, listedPrice: number) => {
    try {
      await apiFetch(`/v1/items/seller/listings/${itemId}`, {
        method: "PATCH",
        body: JSON.stringify({ listedPrice }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update listing");
    }
  };

  const delist = async (itemId: number) => {
    try {
      await apiFetch(`/v1/items/seller/listings/${itemId}/delist`, { method: "POST" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delist item");
    }
  };

  return (
    <Layout>
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="hud-panel p-5">
          <h1 className="text-2xl font-bold tracking-tight">Seller Dashboard</h1>
          <p className="text-xs font-mono text-muted-foreground mt-2">
            Manage listings, update price, and delist instantly.
          </p>
        </div>

        {error && (
          <div className="border border-destructive/30 bg-destructive/10 p-3 rounded text-sm">
            {error}
          </div>
        )}

        <div className="market-panel p-4">
          {loading ? (
            <p className="text-sm font-mono text-muted-foreground">Loading...</p>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <div key={item.id} className="border border-border/70 rounded p-3 space-y-2">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="font-semibold text-sm">{item.marketHashName}</p>
                      <p className="text-xs font-mono text-muted-foreground">
                        Status: {item.status} | Pattern: {item.patternIndex ?? "n/a"}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-mono">${item.listedPrice?.toFixed(2) ?? "—"}</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      className="px-3 py-1 text-xs rounded border border-primary/40 text-primary"
                      onClick={() => relist(item.id, (item.listedPrice ?? 10) + 1)}
                    >
                      +$1 Price
                    </button>
                    <button
                      className="px-3 py-1 text-xs rounded border border-border"
                      onClick={() => delist(item.id)}
                    >
                      Delist
                    </button>
                  </div>
                </div>
              ))}
              {items.length === 0 && (
                <p className="text-sm font-mono text-muted-foreground">
                  No seller listings found for your account yet.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
