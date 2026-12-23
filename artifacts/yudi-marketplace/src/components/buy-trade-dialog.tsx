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
import { useI18n } from "@/lib/i18n";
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
    | "id"
    | "marketHashName"
    | "previewBotTotal"
    | "previewP2pTotal"
    | "sellerType"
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
  const { t } = useI18n();
  const { data: user } = useGetMe({
    query: {
      queryKey: getGetMeQueryKey(),
      enabled: hasStoredAuthToken(),
      retry: false,
    },
  });
  const createTrade = useCreateTrade();
  const [error, setError] = useState<string | null>(null);

  // Iteration B: the lane is a property of the item, not a buyer choice —
  // BOT items fulfill instantly from the platform liquidity pool, user
  // items trade on the P2P lane (the API rejects mismatches).
  const tradeType: TradeType = item.sellerType === "bot" ? "bot" : "p2p";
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
              data?.error ?? err.message ?? t("Не удалось создать сделку."),
            );
          } else {
            setError(t("Не удалось создать сделку."));
          }
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="font-mono sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-sans">{t("Подтвердить покупку")}</DialogTitle>
          <DialogDescription className="text-left text-xs">
            {item.marketHashName}
          </DialogDescription>
        </DialogHeader>

        {!user ? (
          <div className="space-y-2 text-sm">
            <p className="text-muted-foreground">
              {t("Войдите через Steam, чтобы продолжить.")}
            </p>
            <Link href="/auth">
              <Button className="w-full" onClick={() => onOpenChange(false)}>
                {t("Connect Steam")}
              </Button>
            </Link>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 text-xs">
              <span
                className={`px-2 py-1 rounded border font-bold ${
                  tradeType === "bot"
                    ? "border-primary text-primary"
                    : "border-border text-muted-foreground"
                }`}
              >
                {tradeType.toUpperCase()}
              </span>
              <span className="text-muted-foreground">
                {tradeType === "bot"
                  ? t("Мгновенная доставка из пула платформы")
                  : t("Доставка от продавца (P2P)")}
              </span>
            </div>
            <div className="rounded border border-border bg-background/50 p-3 space-y-1 text-sm">
              <div className="flex justify-between text-muted-foreground">
                <span>{t("Тип")}</span>
                <span>
                  {tradeType === "bot"
                    ? `${t("Bot")} (${t("быстрее")})`
                    : `${t("P2P")} (${t("дешевле")})`}
                </span>
              </div>
              <div className="flex justify-between font-bold text-primary text-lg">
                <span>{t("Итого")}</span>
                <span>
                  ${total.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                </span>
              </div>
              <p className="text-xs text-muted-foreground pt-1">
                {t("Комиссии и spread уже включены (как в калькуляторе на /pricing).")}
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
                {t("Отмена")}
              </Button>
              <Button
                onClick={handleConfirm}
                disabled={createTrade.isPending}
              >
                {createTrade.isPending ? t("Создание…") : t("Создать сделку")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
