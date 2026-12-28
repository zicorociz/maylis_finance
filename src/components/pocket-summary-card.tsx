import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import type { PocketSummary } from "@/lib/finance";
import { useLanguage } from "@/lib/i18n";
import { formatDateID } from "@/lib/money";
import { derivePockets } from "@/lib/pockets";
import { Money } from "@/lib/privacy";

/** The four pockets at a glance; the daily figure leads. */
export function PocketSummaryCard({ summary }: { summary: PocketSummary }) {
  const { t } = useLanguage();
  const pockets = derivePockets(summary);
  return (
    <section aria-labelledby="home-pockets" data-testid="home-pockets">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="home-pockets" className="text-base font-semibold">
          {t("homePockets")}
        </h2>
        <Link
          to="/app/money-plan"
          className="-my-2 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand"
        >
          {t("homeSeeAll")}
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <div className="card-surface p-5">
        <p className="text-sm font-medium text-muted-foreground">{t("pocketDaily")}</p>
        <p className="mt-1 break-words text-3xl font-bold tracking-tight" data-testid="home-daily">
          <Money value={pockets.daily} />
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("pocketDailyHint", { n: summary.daysLeft, date: formatDateID(summary.periodEnd) })}
        </p>
        <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-border pt-4">
          {[
            ["bg-chart-1", t("pocketTagMonthly"), pockets.monthly] as const,
            ["bg-chart-3", t("pocketSavings"), pockets.savings] as const,
            ["bg-chart-2", t("pocketEmergency"), pockets.emergency] as const,
          ].map(([color, label, value]) => (
            <div key={label} className="flex min-w-0 flex-col justify-between">
              <dt className="flex items-start gap-1.5 text-xs text-muted-foreground">
                <span className={`mt-1 size-2 shrink-0 rounded-full ${color}`} aria-hidden="true" />
                <span className="min-w-0">{label}</span>
              </dt>
              <dd className="mt-1 break-words text-[13px] font-semibold tracking-tight">
                <Money value={value} />
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
