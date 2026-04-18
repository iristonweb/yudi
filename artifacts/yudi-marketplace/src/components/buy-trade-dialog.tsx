import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ApiError,
  getGetMeQueryKey,
  useCreateTrade,
  useGetMe,
  type MarketplaceItem,
} from "@workspace/api-client-react";
import { hasStoredAuthToken } from "@/lib/auth";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type TradeType = "bot" | "p2p";

interface BuyTradeDialogProps {
  item: Pick<
    MarketplaceItem,
    "id" | "marketHashName" | "previewBotTotal" | "previewP2pTotal"
  >;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function BuyTradeDialog({
  item,
  open,
  onOpenChange,
}: BuyTradeDialogProps) {
  const [, setLocation] = useLocation();
  const { data: user } = useGetMe({
    query: {
      queryKey: getGetMeQueryKey(),
      enabled: hasStoredAuthToken(),
      retry: false,
    },
  });
  const createTrade = useCreateTrade();
  const [tradeType, setTradeType] = useState<TradeType>("bot");
  const [error, setError] = useState<string | null>(null);

  const total = tradeType === "bot" ? item.previewBotTotal : item.previewP2pTotal;

  const handleConfirm = () => {
    if (!user) return;
    setError(null);
    const idempotencyKey = crypto.randomUUID();
    createTrade.mutate(
      {
        data: {
          itemId: item.id,
          tradeType,
          idempotencyKey,
        },
      },
      {
        onSuccess: (trade) => {
          onOpenChange(false);
          setLocation(`/trades/${trade.id}`);
        },
        onError: (err) => {
          if (err instanceof ApiError) {
            const data = err.data as { error?: string; code?: string } | null;
            setError(
              data?.error ?? err.message ?? "Не удалось создать сделку.",
            );
          } else {
            setError("Не удалось создать сделку.");
          }
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="font-mono sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-sans">Подтвердить покупку</DialogTitle>
          <DialogDescription className="text-left text-xs">
            {item.marketHashName}
          </DialogDescription>
        </DialogHeader>

        {!user ? (
          <div className="space-y-2 text-sm">
            <p className="text-muted-foreground">
              Войдите через Steam, чтобы продолжить.
            </p>
            <Link href="/auth">
              <Button className="w-full" onClick={() => onOpenChange(false)}>
                Connect Steam
              </Button>
            </Link>
          </div>
        ) : (
          <>
            <div className="flex gap-2">
              {(["bot", "p2p"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTradeType(t)}
                  className={`flex-1 py-2 text-sm rounded border transition-colors ${
                    tradeType === t
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-muted-foreground border-border hover:border-primary/50"
                  }`}
                >
                  {t.toUpperCase()}
                </button>
              ))}
            </div>
            <div className="rounded border border-border bg-background/50 p-3 space-y-1 text-sm">
              <div className="flex justify-between text-muted-foreground">
                <span>Тип</span>
                <span>{tradeType === "bot" ? "Bot (быстрее)" : "P2P (дешевле)"}</span>
              </div>
              <div className="flex justify-between font-bold text-primary text-lg">
                <span>Итого</span>
                <span>
                  ${total.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                </span>
              </div>
              <p className="text-xs text-muted-foreground pt-1">
                Комиссии и spread уже включены (как в калькуляторе на /pricing).
              </p>
            </div>
            {error && (
              <div className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded p-2">
                {error}
              </div>
            )}
            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={createTrade.isPending}
              >
                Отмена
              </Button>
              <Button
                onClick={handleConfirm}
                disabled={createTrade.isPending}
              >
                {createTrade.isPending ? "Создание…" : "Создать сделку"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
