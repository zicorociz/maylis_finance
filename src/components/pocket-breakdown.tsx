import { useLanguage, type TranslationKey } from "@/lib/i18n";
import { Money, usePrivacy } from "@/lib/privacy";
import type { Assessment } from "@/lib/readiness";
import { cn } from "@/lib/utils";

type Row = {
  id: string;
  label: TranslationKey;
  hint: TranslationKey;
  value: number | null;
  color: string;
};

/** How the real balances are divided today. Unknown amounts show a dash, never zero. */
export function PocketBreakdown({
  pockets,
  total,
  pro,
}: {
  pockets: Assessment["pockets"];
  total: number;
  pro: boolean;
}) {
  const { t } = useLanguage();
  const { hidden } = usePrivacy();
  const rows: Row[] = [
    {
      id: "daily",
      label: "pocketDaily",
      hint: "pocketDailyHint",
      value: pockets.daily,
      color: "bg-[#2B70FA]",
    },
    {
      id: "emergency",
      label: "pocketEmergency",
      hint: "pocketEmergencyHint",
      value: pockets.emergency,
      color: "bg-[#8B46CE]",
    },
    {
      id: "goals",
      label: "pocketGoals",
      hint: pro || pockets.goals > 0 ? "pocketGoalsHint" : "pocketGoalsFreeHint",
      value: pockets.goals,
      color: "bg-[#FFC83D]",
    },
    {
      id: "investable",
      label: "pocketInvestable",
      hint: "pocketInvestableHint",
      value: pockets.investable,
      color: "bg-[#111111]",
    },
  ];
  if (pockets.invested > 0)
    rows.push({
      id: "invested",
      label: "pocketInvested",
      hint: "pocketInvestedHint",
      value: pockets.invested,
      color: "bg-[#9CA3AF]",
    });
  if (pockets.undivided > 0)
    rows.push({
      id: "undivided",
      label: "pocketUndivided",
      hint: "pocketUndividedHint",
      value: pockets.undivided,
      color: "bg-white",
    });

  return (
    <div>
      {!hidden && total > 0 && (
        <div
          className="flex h-4 overflow-hidden rounded-full border-2 border-black bg-white"
          aria-hidden="true"
        >
          {rows.map((row) =>
            row.value ? (
              <div
                key={row.id}
                className={row.color}
                style={{ width: `${(row.value / total) * 100}%` }}
              />
            ) : null,
          )}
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
              <span className="block break-words text-sm font-extrabold">{t(row.label)}</span>
              <span className="block break-words text-xs text-muted-foreground">{t(row.hint)}</span>
            </span>
            <span className="shrink-0 text-right text-sm font-bold">
              {row.value === null ? "—" : <Money value={row.value} />}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 flex justify-between gap-3 border-t-2 border-black pt-3 text-sm font-extrabold">
        <span>{t("pocketTotal")}</span>
        <Money value={total} />
      </p>
    </div>
  );
}
