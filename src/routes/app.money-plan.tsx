import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Settings2 } from "lucide-react";
import { AccountDialog } from "@/components/account-dialog";
import { MoneyProfileSheet } from "@/components/money-profile-sheet";
import { PocketBreakdown } from "@/components/pocket-breakdown";
import { PaydayCard } from "@/components/payday-card";
import { PocketSetupDialog } from "@/components/pocket-setup-dialog";
import { PurchaseSimulator } from "@/components/purchase-simulator";
import { EmptyStateCard, ErrorState, LoadingState } from "@/components/query-state";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import {
  emergencyAdequacy,
  emergencyTarget,
  MIN_EXPENSE_ENTRIES,
  multiplierFor,
  usualMonthlyExpense,
} from "@/lib/emergency-fund";
import { usePocketSummary, type PocketSummary } from "@/lib/finance";
import { useLanguage } from "@/lib/i18n";
import { formatIDR, toMinor } from "@/lib/money";
import { derivePockets } from "@/lib/pockets";
import { usePrivacy } from "@/lib/privacy";
import { isPro, useProfile } from "@/lib/profile";

export const Route = createFileRoute("/app/money-plan")({
  component: MoneyPlanPage,
  head: () => ({ meta: [{ title: "Money pockets · Maylis Finance" }] }),
});

function MoneyPlanPage() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const summary = usePocketSummary(user?.id);
  const profile = useProfile(user?.id);
  const [accountOpen, setAccountOpen] = useState(false);
  return (
    <div className="mx-auto w-full max-w-xl">
      <p className="eyebrow">{t("planEyebrow")}</p>
      <h1 className="page-title mb-5 mt-2">{t("planTitle")}</h1>
      {summary.isError ? (
        <ErrorState message={t("planError")} retry={() => void summary.refetch()} />
      ) : !summary.data ? (
        <LoadingState variant="cards" />
      ) : summary.data.accountCount === 0 ? (
        <EmptyStateCard
          title={t("emptyAccountsTitle")}
          description={t("emptyAccountsDesc")}
          action={<Button onClick={() => setAccountOpen(true)}>{t("addAnAccount")}</Button>}
        />
      ) : (
        <Plan summary={summary.data} pro={isPro(profile.data)} />
      )}
      <AccountDialog open={accountOpen} onOpenChange={setAccountOpen} />
    </div>
  );
}

function Plan({ summary, pro }: { summary: PocketSummary; pro: boolean }) {
  const { t } = useLanguage();
  const [setupOpen, setSetupOpen] = useState(false),
    [settingsOpen, setSettingsOpen] = useState(false);
  return (
    <div className="space-y-5">
      <section className="card-surface p-5" data-testid="pocket-section">
        {summary.configured ? (
          <PocketBreakdown summary={summary} pockets={derivePockets(summary)} />
        ) : (
          <>
            <h2 className="text-lg font-bold tracking-tight">{t("pocketNotSet")}</h2>
            <p className="mt-2 text-sm">{t("pocketNotSetBody")}</p>
          </>
        )}
        <Button className="mt-5 h-12 w-full" onClick={() => setSetupOpen(true)}>
          {t(summary.configured ? "pocketChange" : "pocketSetUp")}
        </Button>
        <p className="mt-3 text-xs text-muted-foreground">{t("planVirtualNote")}</p>
      </section>
      {summary.configured && <PurchaseSimulator summary={summary} />}
      <PaydayCard summary={summary} pro={pro} />
      <EmergencyProgress summary={summary} />
      <Button variant="outline" className="h-12 w-full" onClick={() => setSettingsOpen(true)}>
        <Settings2 size={16} aria-hidden="true" />
        {t("profileTitle")}
      </Button>
      <PocketSetupDialog summary={summary} open={setupOpen} onOpenChange={setSetupOpen} />
      <MoneyProfileSheet
        summary={summary}
        pro={pro}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
      />
    </div>
  );
}

function EmergencyProgress({ summary }: { summary: PocketSummary }) {
  const { t } = useLanguage();
  const { hidden } = usePrivacy();
  const mask = (minor: number) => (hidden ? "••••••" : formatIDR(minor / 100));
  const usual = usualMonthlyExpense({
    firstEntryDate: summary.firstEntryDate,
    months: summary.months,
    estimate: summary.profile?.manual_monthly_expense ?? null,
  });
  const target = emergencyTarget(usual.amount, summary.profile);
  const current = toMinor(summary.emergency);
  const { ratioBp } = emergencyAdequacy(current, target);
  const percent = ratioBp === null ? null : Math.floor(ratioBp / 100);
  return (
    <section className="card-surface p-5" aria-labelledby="ef-title" data-testid="ef-progress">
      <h2 id="ef-title" className="text-lg font-bold tracking-tight">
        {t("efTitle")}
      </h2>
      {target === null || percent === null ? (
        <p className="mt-2 text-sm">{t("efUnknown", { min: MIN_EXPENSE_ENTRIES })}</p>
      ) : (
        <>
          <p className="mt-2 text-xl font-bold tabular-nums">{percent}%</p>
          <div
            role="progressbar"
            aria-label={t("efTitle")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(percent, 100)}
            className="bar-grow mt-1 h-2.5 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-chart-2"
              style={{ width: `${Math.min(percent, 100)}%` }}
            />
          </div>
          <p className="mt-2 text-xs">
            {t("efOf", { current: mask(current), target: mask(target) })}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {summary.profile?.manual_ef_target
              ? t("efManual")
              : t("efMultiplier", { n: multiplierFor(summary.profile) })}
          </p>
        </>
      )}
      {usual.amount !== null && (
        <p className="mt-1 text-xs text-muted-foreground">
          {t(usual.source === "estimate" ? "efBasisEstimate" : "efBasisLedger", {
            amount: mask(usual.amount),
          })}
        </p>
      )}
    </section>
  );
}
