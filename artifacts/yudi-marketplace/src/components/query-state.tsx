import { ApiError } from "@workspace/api-client-react";

interface QueryErrorStateProps {
  error: unknown;
  retryLabel?: string;
  onRetry?: () => void;
  loginHref?: string;
}

export function QueryErrorState({
  error,
  retryLabel = "Retry",
  onRetry,
  loginHref = "/auth",
}: QueryErrorStateProps) {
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
      : "Unknown error";

  if (status === 401 || status === 403) {
    return (
      <div className="bg-card border border-border rounded-lg p-8 text-center space-y-2">
        <p className="text-sm font-mono text-muted-foreground">
          You need to sign in to access this section.
        </p>
        <a href={loginHref} className="text-sm font-mono text-primary hover:underline">
          Go to sign in
        </a>
      </div>
    );
  }

  return (
    <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-6 text-center space-y-2">
      <p className="text-sm font-mono text-destructive">
        Failed to load data. Please try again.
      </p>
      <p className="text-xs font-mono text-muted-foreground">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-2 text-xs font-mono text-primary hover:underline"
        >
          {retryLabel}
        </button>
      ) : null}
    </div>
  );
}
