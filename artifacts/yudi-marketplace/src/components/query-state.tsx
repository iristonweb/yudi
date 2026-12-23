import { ApiError } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n";

interface QueryErrorStateProps {
  error: unknown;
  retryLabel?: string;
  onRetry?: () => void;
  loginHref?: string;
}

export function QueryErrorState({
  error,
  retryLabel,
  onRetry,
  loginHref = "/auth",
}: QueryErrorStateProps) {
  const { t } = useI18n();
  const isApiError = error instanceof ApiError;
  const status = isApiError ? error.status : undefined;
  const apiData =
    isApiError && error.data && typeof error.data === "object"
      ? (error.data as Record<string, unknown>)
      : undefined;
  const message = isApiError
    ? (typeof apiData?.error === "string" ? apiData.error : error.message)
    : error instanceof Error
      ? error.message
      : t("Неизвестная ошибка");

  if (status === 401 || status === 403) {
    return (
      <div className="bg-card border border-border rounded-lg p-8 text-center space-y-2">
        <p className="text-sm font-mono text-muted-foreground">
          {t("Войдите, чтобы получить доступ к этому разделу.")}
        </p>
        <a href={loginHref} className="text-sm font-mono text-primary hover:underline">
          {t("Перейти ко входу")}
        </a>
      </div>
    );
  }

  return (
    <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-6 text-center space-y-2">
      <p className="text-sm font-mono text-destructive">
        {t("Не удалось загрузить данные. Попробуйте ещё раз.")}
      </p>
      <p className="text-xs font-mono text-muted-foreground">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-2 text-xs font-mono text-primary hover:underline"
        >
          {retryLabel ?? t("Повторить")}
        </button>
      ) : null}
    </div>
  );
}
