import type { PocketSummary } from "@/lib/finance";
import { useLanguage } from "@/lib/i18n";
import { formatDateID, formatIDR } from "@/lib/money";
import type { Pockets } from "@/lib/pockets";
import { Money, usePrivacy } from "@/lib/privacy";
import { cn } from "@/lib/utils";

/** The four pockets: two set aside, two derived. */
export function PocketBreakdown({
  summary,
  pockets,
}: {
  summary: PocketSummary;
  pockets: Pockets;
}) {
  const { t } = useLanguage();
  const { hidden } = usePrivacy();
  const mask = (value: number) => (hidden ? "••••••" : formatIDR(value));
  const rows = [
    {
      id: "monthly",
      label: t("pocketMonthly"),
      hint: t("pocketMonthlyHint"),
      value: pockets.monthly,
      color: "bg-[#2B70FA]",
    },
    {
      id: "savings",
      label: t("pocketSavings"),
      hint: t("pocketSavingsHint"),
      value: pockets.savings,
      color: "bg-[#FFC83D]",
    },
    {
      id: "emergency",
      label: t("pocketEmergency"),
      hint: t("pocketEmergencyHint"),
      value: pockets.emergency,
      color: "bg-[#8B46CE]",
    },
  ];
  const parts = pockets.monthly + pockets.savings + pockets.emergency;
  return (
    <div>
      <div data-testid="pocket-daily">
        <p className="text-sm font-extrabold">{t("pocketDaily")}</p>
        <p className="mt-1 break-words text-3xl font-extrabold">
          <Money value={pockets.daily} />
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("pocketDailyHint", { n: summary.daysLeft, date: formatDateID(summary.periodEnd) })}
        </p>
        <p className="text-xs text-muted-foreground">
          {t("pocketSpentToday", { amount: mask(summary.spentToday) })}
        </p>
      </div>
      {pockets.shortage > 0 && (
        <p
          role="alert"
          data-testid="pocket-shortage"
          className="mt-3 rounded-xl bg-destructive/10 p-3 text-sm font-semibold text-destructive"
        >
          {t("pocketShort", { amount: mask(pockets.shortage) })}
        </p>
      )}
      {!hidden && parts > 0 && (
        <div
          className="mt-4 flex h-4 overflow-hidden rounded-full border-2 border-black bg-white"
          aria-hidden="true"
        >
          {rows.map((row) => (
            <div
              key={row.id}
              className={row.color}
              style={{ width: `${(row.value / parts) * 100}%` }}
            />
          ))}
        </div>
      )}
      <ul className="mt-4 space-y-3">
        {rows.map((row) => (
          <li key={row.id} className="flex items-start gap-3" data-testid={`pocket-${row.id}`}>
            <span
              aria-hidden="true"
              className={cn("mt-1 size-3.5 shrink-0 rounded-sm border-2 border-black", row.color)}
            />
            <span className="min-w-0 flex-1">
              <span className="block break-words text-sm font-extrabold">{row.label}</span>
              <span className="block break-words text-xs text-muted-foreground">{row.hint}</span>
            </span>
            <span className="shrink-0 text-right text-sm font-bold">
              <Money value={row.value} />
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 flex justify-between gap-3 border-t-2 border-black pt-3 text-sm font-extrabold">
        <span>{t("pocketTotal")}</span>
        <Money value={pockets.total} />
      </p>
    </div>
  );
}
