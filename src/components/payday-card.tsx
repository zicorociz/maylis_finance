import { useState } from "react";
import { toast } from "sonner";
import { CalendarDays } from "lucide-react";
import { Label } from "./ui/label";
import { UpgradeCard } from "./upgrade-card";
import {
  friendlyError,
  saveMoneyProfile,
  useRefreshMoney,
  type PocketSummary,
} from "@/lib/finance";
import { useLanguage } from "@/lib/i18n";
import { formatDateID } from "@/lib/money";
import { spendingPeriod } from "@/lib/pockets";

/** The period daily money is split over. A custom payday is Pro; PostgreSQL enforces it. */
export function PaydayCard({ summary, pro }: { summary: PocketSummary; pro: boolean }) {
  const { t } = useLanguage();
  const refresh = useRefreshMoney();
  const saved = summary.profile?.payday ?? null;
  const [pending, setPending] = useState<number | null>();
  const saving = pending !== undefined;
  const payday = saving ? pending : saved;
  const period = saving
    ? spendingPeriod(summary.asOf, pending)
    : { start: summary.periodStart, end: summary.periodEnd, daysLeft: summary.daysLeft };

  async function save(next: number | null) {
    setPending(next);
    try {
      await saveMoneyProfile({ payday: next });
      if (await refresh()) toast.success(t("profileSaved"));
      else toast.warning(t("entrySavedStale"));
    } catch (e) {
      toast.error(friendlyError(e, t("profileErrSave")));
    } finally {
      setPending(undefined);
    }
  }

  return (
    <section className="card-surface p-5" aria-labelledby="payday-title" data-testid="payday-card">
      <div className="flex items-center gap-3">
        <span className="icon-tile bg-tint text-brand">
          <CalendarDays size={20} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id="payday-title" className="text-lg font-bold tracking-tight">
            {t("paydayTitle")}
          </h2>
          <p className="text-xs text-muted-foreground" data-testid="payday-period">
            {t("paydayPeriod", {
              from: formatDateID(period.start),
              to: formatDateID(period.end),
              n: period.daysLeft,
            })}
          </p>
        </div>
      </div>
      {pro ? (
        <div className="mt-4 space-y-2">
          <Label htmlFor="plan-payday">{t("profilePayday")}</Label>
          <select
            id="plan-payday"
            className="native-select"
            value={payday ?? ""}
            disabled={saving}
            onChange={(e) => void save(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">{t("profilePaydayCalendar")}</option>
            {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {t("profilePaydayDay", { n })}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">
            {t(payday !== null && payday > 28 ? "profilePaydayShort" : "paydayBody")}
          </p>
        </div>
      ) : (
        <UpgradeCard reason={t("paydayProReason")} compact className="mt-4" />
      )}
    </section>
  );
}
