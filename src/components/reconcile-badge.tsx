import { AlertTriangle, CheckCircle2, CircleDashed } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { formatDateID, todayISO } from "@/lib/money";
import { reconcileBadge } from "@/lib/reconcile";
import type { ReconciliationStatus } from "@/lib/finance";
import { cn } from "@/lib/utils";

/** "Last reconciled" pill. State is never carried by colour alone: an icon and a sentence say it too. */
export function ReconcileBadge({
  status,
  className,
  showAsOf = false,
}: {
  status: ReconciliationStatus | undefined;
  className?: string;
  showAsOf?: boolean;
}) {
  const { t } = useLanguage();
  const badge = reconcileBadge(status, todayISO());
  const label =
    badge.state === "never"
      ? t("reconNever")
      : badge.drifted
        ? t("reconDrifted")
        : badge.state === "stale"
          ? t("reconStale", { n: badge.days ?? 0 })
          : badge.days === 0
            ? t("reconToday")
            : badge.days === 1
              ? t("reconYesterday")
              : t("reconDaysAgo", { n: badge.days ?? 0 });
  const attention = badge.state === "stale" || badge.drifted;
  const Icon = badge.state === "never" ? CircleDashed : attention ? AlertTriangle : CheckCircle2;
  return (
    <span
      data-testid="reconcile-badge"
      data-state={badge.drifted ? "drifted" : badge.state}
      title={t("reconManualNote")}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold leading-tight",
        badge.state === "never" && "border-dashed border-input bg-card text-foreground",
        badge.state !== "never" && !attention && "border-transparent bg-tint text-brand",
        attention &&
          badge.state !== "never" &&
          "border-transparent bg-warning text-warning-foreground",
        className,
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">
        {label}
        {showAsOf && status?.last_reconciled_date
          ? ` · ${t("reconAsOf", { date: formatDateID(status.last_reconciled_date) })}`
          : ""}
      </span>
    </span>
  );
}
