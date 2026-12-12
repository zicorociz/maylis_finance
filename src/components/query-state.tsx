import { AlertCircle, RefreshCw, Wallet } from "lucide-react";
import { Button } from "./ui/button";
import { useLanguage } from "@/lib/i18n";
export function LoadingState({ label }: { label?: string }) {
  const { t } = useLanguage();
  return (
    <div role="status" aria-live="polite" className="space-y-4 py-8">
      <span className="sr-only">{label ?? t("qsLoading")}</span>
      <div className="h-8 w-48 animate-pulse rounded-lg bg-muted" />
      <div className="grid gap-4 sm:grid-cols-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-36 animate-pulse rounded-2xl bg-muted" />
        ))}
      </div>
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
      <span className="icon-tile bg-destructive/10 text-destructive">
        <AlertCircle size={22} />
      </span>
      <h2 className="text-lg font-extrabold tracking-tight">{title ?? t("qsErrorTitle")}</h2>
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
      <span className="icon-tile bg-primary/10 text-primary">
        <Wallet size={24} />
      </span>
      <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
      <p className="max-w-sm text-sm text-muted-foreground">{description}</p>
      {action}
    </section>
  );
}
