import { AlertCircle, RefreshCw, Wallet } from "lucide-react";
import { Button } from "./ui/button";
import { useLanguage } from "@/lib/i18n";
/** Skeletons shaped like what is coming: rows for lists, tall blocks for cards. */
export function LoadingState({
  label,
  variant = "overview",
}: {
  label?: string;
  variant?: "overview" | "list" | "cards";
}) {
  const { t } = useLanguage();
  return (
    <div role="status" aria-live="polite" className={variant === "overview" ? "py-8" : ""}>
      <span className="sr-only">{label ?? t("qsLoading")}</span>
      {variant === "list" ? (
        <div className="divide-y divide-border rounded-3xl border border-border bg-card">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3.5">
              <div className="skeleton size-10 shrink-0 rounded-xl" />
              <div className="flex-1 space-y-2">
                <div className="skeleton h-3.5 w-2/5 rounded-full" />
                <div className="skeleton h-3 w-3/5 rounded-full" />
              </div>
              <div className="skeleton h-3.5 w-20 rounded-full" />
            </div>
          ))}
        </div>
      ) : variant === "cards" ? (
        <div className="space-y-5">
          <div className="skeleton h-72 rounded-3xl" />
          <div className="skeleton h-44 rounded-3xl" />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="skeleton h-8 w-48 rounded-lg" />
          <div className="grid gap-4 sm:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="skeleton h-36 rounded-2xl" />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
export function ErrorState({
  title,
  message,
  retry,
  retryLabel,
}: {
  title?: string;
  message?: string;
  retry: () => void;
  retryLabel?: string;
}) {
  const { t } = useLanguage();
  return (
    <section
      role="alert"
      className="card-surface flex flex-col items-center gap-3 px-5 py-10 text-center"
    >
      <span className="icon-tile pop-in bg-danger/10 text-danger">
        <AlertCircle size={22} />
      </span>
      <h2 className="text-lg font-bold tracking-tight">{title ?? t("qsErrorTitle")}</h2>
      <p className="max-w-md text-sm text-muted-foreground">{message ?? t("qsErrorBody")}</p>
      <Button variant="outline" onClick={retry}>
        <RefreshCw size={16} />
        {retryLabel ?? t("tryAgain")}
      </Button>
    </section>
  );
}
export function EmptyStateCard({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <section className="card-surface flex flex-col items-center gap-3 px-5 py-12 text-center">
      <span className="pop-in">
        <span className="icon-tile float bg-tint text-brand">
          <Wallet size={24} />
        </span>
      </span>
      <h2 className="text-lg font-bold tracking-tight">{title}</h2>
      <p className="max-w-sm text-sm text-muted-foreground">{description}</p>
      {action}
    </section>
  );
}
