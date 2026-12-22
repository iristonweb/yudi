import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { MessageSquarePlus, Star } from "lucide-react";
import { ApiError, getGetMeQueryKey, useGetMe } from "@workspace/api-client-react";
import {
  getReviewsQueryKey,
  pluralRu,
  useReviews,
  type PlayerReview,
} from "@/hooks/use-market-data";
import { apiFetch } from "@/lib/http";
import { currentLang, useI18n } from "@/lib/i18n";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

const RATING_LABELS: Record<number, string> = {
  1: "Ужасно",
  2: "Плохо",
  3: "Нормально",
  4: "Хорошо",
  5: "Отлично",
};

const REVIEW_MIN_LENGTH = 3;
const REVIEW_MAX_LENGTH = 600;

function Stars({ value, className = "" }: { value: number; className?: string }) {
  return (
    <span className={`inline-flex gap-0.5 ${className}`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`h-3.5 w-3.5 ${
            n <= value ? "fill-primary text-primary" : "text-muted-foreground/40"
          }`}
        />
      ))}
    </span>
  );
}

function ReviewCard({ review, idx }: { review: PlayerReview; idx: number }) {
  const author = review.author;
  const initial = (author.displayName || "?").trim().charAt(0).toUpperCase();
  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ delay: Math.min(idx * 0.05, 0.35), duration: 0.4 }}
      className="hud-panel p-4 flex flex-col gap-3 reveal-rise min-w-0"
      data-testid={`review-card-${review.id}`}
    >
      <div className="flex items-center gap-3">
        {author.avatarUrl ? (
          <img
            src={author.avatarUrl}
            alt={author.displayName}
            loading="lazy"
            className="h-9 w-9 rounded-full border border-border object-cover"
          />
        ) : (
          <span className="h-9 w-9 rounded-full border border-primary/40 bg-primary/10 text-primary font-bold flex items-center justify-center text-sm">
            {initial}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium truncate">{author.displayName}</p>
          <p className="text-[10px] font-mono text-muted-foreground">
            {new Date(review.createdAt).toLocaleDateString(
              currentLang() === "en" ? "en-US" : "ru-RU",
              {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
              },
            )}
          </p>
        </div>
        <Stars value={review.rating} />
      </div>
      <p className="text-sm text-muted-foreground leading-relaxed line-clamp-4">
        {review.text}
      </p>
    </motion.article>
  );
}

/**
 * «Отзывы игроков» — public reviews with an aggregate rating.
 * Signed-in users can post or edit their own review (one per user).
 * Hidden entirely until the reviews table is migrated (ready:false).
 */
export default function ReviewsSection() {
  const { t } = useI18n();
  const { data, isError } = useReviews();
  // Real auth state from /auth/me — hasStoredAuthToken() is always true
  // (HttpOnly cookie sessions), so it must not gate signed-in UI.
  const { data: me } = useGetMe({
    query: { queryKey: getGetMeQueryKey(), retry: false },
  });
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogLoading, setDialogLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rating, setRating] = useState(5);
  const [text, setText] = useState("");

  const reviews = data?.reviews ?? [];
  const aggregate = data?.aggregate;

  const openDialog = async () => {
    setDialogOpen(true);
    setDialogLoading(true);
    try {
      const mine = await apiFetch<{
        review: { rating: number; text: string } | null;
      }>("/v1/reviews/me");
      if (mine.review) {
        setRating(mine.review.rating);
        setText(mine.review.text);
      } else {
        setRating(5);
        setText("");
      }
    } catch {
      setRating(5);
      setText("");
    } finally {
      setDialogLoading(false);
    }
  };

  useEffect(() => {
    if (!dialogOpen) return;
    return () => setSaving(false);
  }, [dialogOpen]);

  const submitReview = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await apiFetch("/v1/reviews", {
        method: "POST",
        body: JSON.stringify({ rating, text: text.trim() }),
      });
      await queryClient.invalidateQueries({ queryKey: getReviewsQueryKey() });
      toast({
        title: t("Спасибо за отзыв!"),
        description: t("Он уже опубликован на странице маркетплейса."),
      });
      setDialogOpen(false);
    } catch (err) {
      const message =
        err instanceof ApiError &&
        err.data &&
        typeof err.data === "object" &&
        typeof (err.data as { message?: unknown }).message === "string"
          ? (err.data as { message: string }).message
          : err instanceof Error
            ? err.message
            : t("Не удалось сохранить отзыв");
      toast({
        title: t("Не удалось сохранить отзыв"),
        description: message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  if (isError || !data?.ready) return null;

  const signedIn = !!me;

  if (reviews.length === 0 && !signedIn) return null;

  return (
    <section className="space-y-5" data-testid="reviews-section">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="space-y-2">
          <h2 className="font-bold tracking-tight text-xl">
            {t("Отзывы игроков")}
          </h2>
          {aggregate && aggregate.count > 0 && (
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-3xl font-bold gradient-text">
                {aggregate.averageRating?.toLocaleString(
                  currentLang() === "en" ? "en-US" : "ru-RU",
                  {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  },
                )}
              </span>
              <Stars value={Math.round(aggregate.averageRating ?? 0)} />
              <span className="text-xs font-mono text-muted-foreground">
                {aggregate.count.toLocaleString(
                  currentLang() === "en" ? "en-US" : "ru-RU",
                )}{" "}
                {pluralRu(
                  aggregate.count,
                  t("отзыв"),
                  t("отзыва"),
                  t("отзывов"),
                )}
              </span>
            </div>
          )}
        </div>
        {signedIn && (
          <button
            type="button"
            onClick={() => {
              void openDialog();
            }}
            className="inline-flex items-center gap-2 text-sm font-mono border border-primary/40 text-primary px-4 py-2 rounded-md hover:bg-primary/15 transition-colors cta-glow"
          >
            <MessageSquarePlus className="h-4 w-4" />
            {t("Оставить отзыв")}
          </button>
        )}
      </div>

      {reviews.length === 0 ? (
        <div className="hud-panel p-6 text-center">
          <p className="font-mono text-sm text-muted-foreground">
            {t(
              "Отзывов пока нет — станьте первым, кто расскажет о сделке в YUDI ARENA.",
            )}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {reviews.map((review, idx) => (
            <ReviewCard key={review.id} review={review} idx={idx} />
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Ваш отзыв о YUDI ARENA")}</DialogTitle>
            <DialogDescription>
              {t("Один отзыв на аккаунт — повторная отправка редактирует его.")}
            </DialogDescription>
          </DialogHeader>
          {dialogLoading ? (
            <p className="py-6 text-center text-sm font-mono text-muted-foreground">
              {t("Загрузка…")}
            </p>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="flex gap-1.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-label={t("Оценка {n}", { n })}
                      onClick={() => setRating(n)}
                      className="p-1 transition-transform hover:scale-110"
                    >
                      <Star
                        className={`h-7 w-7 transition-colors ${
                          n <= rating
                            ? "fill-primary text-primary"
                            : "text-muted-foreground/40"
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <span className="text-sm font-mono text-muted-foreground">
                  {t(RATING_LABELS[rating])}
                </span>
              </div>
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t(
                  "Расскажите о сделке: скорость, цены, поддержка…",
                )}
                rows={4}
                maxLength={REVIEW_MAX_LENGTH}
              />
              <p className="text-[11px] font-mono text-muted-foreground text-right">
                {text.trim().length}/{REVIEW_MAX_LENGTH}
              </p>
            </div>
          )}
          <DialogFooter>
            <button
              type="button"
              onClick={() => setDialogOpen(false)}
              className="text-sm font-mono px-4 py-2 rounded-md border border-border text-muted-foreground hover:text-foreground transition-colors"
            >
              {t("Отмена")}
            </button>
            <button
              type="button"
              onClick={() => {
                void submitReview();
              }}
              disabled={
                saving ||
                text.trim().length < REVIEW_MIN_LENGTH ||
                text.trim().length > REVIEW_MAX_LENGTH
              }
              className="text-sm font-mono bg-primary text-primary-foreground px-4 py-2 rounded-md cta-glow disabled:opacity-50"
            >
              {saving ? t("Отправка…") : t("Опубликовать")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
