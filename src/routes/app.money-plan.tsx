import { useMemo, useState, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Info, Settings2 } from "lucide-react";
import { AccountDialog } from "@/components/account-dialog";
import { AssetGuideCard } from "@/components/asset-guide-card";
import { EntryDialog } from "@/components/entry-dialog";
import { MoneyProfileSheet } from "@/components/money-profile-sheet";
import { PocketBreakdown } from "@/components/pocket-breakdown";
import { EmptyStateCard, ErrorState, LoadingState } from "@/components/query-state";
import { STATUS_STYLE } from "@/components/readiness-status";
import { Button } from "@/components/ui/button";
import { ASSET_GUIDE_ENABLED } from "@/lib/asset-guide";
import { useAuth } from "@/lib/auth";
import { useAccounts } from "@/lib/finance";
import { useLanguage, type TranslationKey } from "@/lib/i18n";
import { messageText, STATUS_KEY, useMoneyHealth } from "@/lib/money-health";
import { addAmounts, formatIDR, formatSignedIDR } from "@/lib/money";
import { Money, usePrivacy } from "@/lib/privacy";
import { isPro, useProfile } from "@/lib/profile";
import {
  assessReadiness,
  type Assessment,
  type MoneySnapshot,
  type ReadinessScore,
  type ScorePartKey,
} from "@/lib/readiness";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/money-plan")({
  component: MoneyPlanPage,
  head: () => ({ meta: [{ title: "Money plan · Maylis Finance" }] }),
});

function MoneyPlanPage() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const health = useMoneyHealth(user?.id);
  const accounts = useAccounts(user?.id);
  const profile = useProfile(user?.id);
  const assessment = useMemo(
    () => (health.data ? assessReadiness(health.data) : null),
    [health.data],
  );
  const [accountOpen, setAccountOpen] = useState(false);

  return (
    <div className="mx-auto w-full max-w-xl">
      <Link
        to="/app"
        className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-bold underline underline-offset-2"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        {t("backToHub")}
      </Link>
      <p className="eyebrow">{t("planEyebrow")}</p>
      <h1 className="page-title mb-5 mt-2">{t("planTitle")}</h1>

      {health.isError || accounts.isError ? (
        <ErrorState
          message={t("planError")}
          retry={() => {
            void health.refetch();
            void accounts.refetch();
          }}
        />
      ) : !health.data || !accounts.data || !assessment ? (
        <LoadingState />
      ) : health.data.account_count === 0 ? (
        <EmptyStateCard
          title={t("emptyAccountsTitle")}
          description={t("readinessReasonNoAccounts")}
          action={<Button onClick={() => setAccountOpen(true)}>{t("addAnAccount")}</Button>}
        />
      ) : (
        <Plan
          snapshot={health.data}
          assessment={assessment}
          accounts={accounts.data}
          pro={isPro(profile.data)}
        />
      )}
      <AccountDialog open={accountOpen} onOpenChange={setAccountOpen} />
    </div>
  );
}

function Plan({
  snapshot,
  assessment,
  accounts,
  pro,
}: {
  snapshot: MoneySnapshot;
  assessment: Assessment;
  accounts: NonNullable<ReturnType<typeof useAccounts>["data"]>;
  pro: boolean;
}) {
  const { t } = useLanguage();
  const { hidden } = usePrivacy();
  const [settingsOpen, setSettingsOpen] = useState(false),
    [entryOpen, setEntryOpen] = useState(false),
    [accountOpen, setAccountOpen] = useState(false);
  const style = STATUS_STYLE[assessment.status];
  const Icon = style.icon;
  const { emergency, reserve, averageCashflow, monthlyExpense, nextStep } = assessment;
  const mask = (text: string) => (hidden ? "••••••" : text);
  const percent = emergency.ratioBp === null ? null : Math.floor(emergency.ratioBp / 100);

  return (
    <div className="space-y-5">
      <section
        className={cn(
          "rounded-2xl border-2 border-black p-5 shadow-[6px_6px_0px_0px_#000000]",
          style.className,
        )}
        data-testid="readiness-status"
      >
        <p className="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
          <Icon size={26} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{t(STATUS_KEY[assessment.status])}</span>
        </p>
        <p className="mt-2 break-words text-sm font-medium" data-testid="readiness-reason">
          {messageText(t, hidden, assessment.reason)}
        </p>
        <div className="mt-4 rounded-xl border-2 border-black bg-white p-4 text-[#111111]">
          <p className="text-xs font-bold">{t("planSafeLabel")}</p>
          <p className="mt-1 break-words text-3xl font-extrabold" data-testid="readiness-safe">
            {assessment.safeAmount === null ? (
              <span className="text-base font-semibold">{t("planSafeUnknown")}</span>
            ) : (
              <Money value={assessment.safeAmount} />
            )}
          </p>
        </div>
      </section>

      {assessment.score && <ScoreSummary score={assessment.score} />}

      {assessment.warnings.length > 0 && (
        <section className="rounded-2xl border-2 border-black bg-white p-4">
          <p className="flex items-center gap-2 text-sm font-extrabold">
            <Info size={16} className="shrink-0" aria-hidden="true" />
            {t("planWarnings")}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
            {assessment.warnings.map((w) => (
              <li key={w.key}>{messageText(t, hidden, w)}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="card-surface p-5" aria-labelledby="plan-checks">
        <h2 id="plan-checks" className="text-lg font-extrabold tracking-tight">
          {t("planChecks")}
        </h2>
        <dl className="mt-4 space-y-4">
          <Check label={t("checkCashflow")}>
            {averageCashflow === null ? (
              <Detail>{t("checkCashflowUnknown")}</Detail>
            ) : (
              <>
                <Value>{mask(formatSignedIDR(averageCashflow))}</Value>
                <Detail>{t("checkCashflowBasis", { n: assessment.validMonths })}</Detail>
              </>
            )}
          </Check>
          <Check label={t("pocketEmergency")}>
            {emergency.target === null || emergency.current === null || percent === null ? (
              <Detail>{t("checkEfUnknown")}</Detail>
            ) : (
              <>
                <Value>{percent}%</Value>
                <div
                  role="progressbar"
                  aria-label={t("pocketEmergency")}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.min(percent, 100)}
                  className="mt-1 h-4 overflow-hidden rounded-full border-2 border-black bg-white"
                >
                  <div
                    className="h-full bg-[#8B46CE]"
                    style={{ width: `${Math.min(percent, 100)}%` }}
                  />
                </div>
                <Detail>
                  {t("checkEfOf", {
                    current: mask(formatIDR(emergency.current)),
                    target: mask(formatIDR(emergency.target)),
                  })}
                </Detail>
                <Detail>
                  {snapshot.profile?.manual_ef_target
                    ? t("checkEfManual")
                    : t("checkEfMultiplier", { n: assessment.multiplier })}
                </Detail>
              </>
            )}
          </Check>
          <Check label={t("checkReserve")}>
            {reserve.needed === null || reserve.funded === null ? (
              <Detail>{t("checkEfUnknown")}</Detail>
            ) : (
              <>
                <Value>{t(reserve.funded >= reserve.needed ? "checkOk" : "checkShort")}</Value>
                <Detail>
                  {t("checkReserveOf", {
                    funded: mask(formatIDR(reserve.funded)),
                    needed: mask(formatIDR(reserve.needed)),
                  })}
                </Detail>
              </>
            )}
          </Check>
        </dl>
        {monthlyExpense !== null && (
          <p className="mt-4 border-t-2 border-black pt-3 text-xs">
            {t(assessment.expenseSource === "estimate" ? "planBasisEstimate" : "planBasisLedger", {
              amount: mask(formatIDR(monthlyExpense)),
            })}
          </p>
        )}
      </section>

      <section className="card-surface p-5" aria-labelledby="plan-pockets">
        <h2 id="plan-pockets" className="mb-4 text-lg font-extrabold tracking-tight">
          {t("planPockets")}
        </h2>
        <PocketBreakdown pockets={assessment.pockets} total={snapshot.total_money} pro={pro} />
        {emergency.current !== null &&
          emergency.target !== null &&
          emergency.current > emergency.target && (
            <p className="mt-3 text-xs font-semibold" data-testid="plan-over-target">
              {t("planOverTarget", {
                amount: mask(formatIDR(addAmounts(emergency.current, -emergency.target))),
              })}
            </p>
          )}
        {snapshot.archived_money > 0 && (
          <p className="mt-3 text-xs text-muted-foreground">
            {t("planArchived", { amount: mask(formatIDR(snapshot.archived_money)) })}
          </p>
        )}
      </section>

      <section
        className="rounded-2xl border-2 border-black bg-[#F7F3EB] p-5 shadow-[4px_4px_0px_0px_#000000]"
        aria-labelledby="plan-next"
      >
        <h2 id="plan-next" className="text-lg font-extrabold tracking-tight">
          {t("planNextStep")}
        </h2>
        <p className="mt-2 break-words text-sm" data-testid="readiness-next">
          {messageText(t, hidden, nextStep)}
        </p>
        {nextStep.action && (
          <Button
            className="mt-4 h-12 w-full"
            onClick={() => {
              if (nextStep.action === "settings") setSettingsOpen(true);
              else if (nextStep.action === "record") setEntryOpen(true);
              else setAccountOpen(true);
            }}
          >
            {t(
              nextStep.action === "settings"
                ? "planOpenSettings"
                : nextStep.action === "record"
                  ? "addAnEntry"
                  : "addAnAccount",
            )}
          </Button>
        )}
      </section>

      {ASSET_GUIDE_ENABLED && (
        <AssetGuideCard assessment={assessment} profile={snapshot.profile} pro={pro} />
      )}

      <Button variant="outline" className="h-12 w-full" onClick={() => setSettingsOpen(true)}>
        <Settings2 size={16} aria-hidden="true" />
        {t("profileTitle")}
      </Button>
      <p className="text-xs text-muted-foreground">{t("planTransferHint")}</p>
      <p className="text-xs text-muted-foreground">{t("planDisclaimer")}</p>

      <MoneyProfileSheet
        snapshot={snapshot}
        accounts={accounts}
        pro={pro}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
      />
      <EntryDialog open={entryOpen} onOpenChange={setEntryOpen} entry={null} />
      <AccountDialog open={accountOpen} onOpenChange={setAccountOpen} />
    </div>
  );
}

const SCORE_PART: Record<ScorePartKey, TranslationKey> = {
  emergency: "scoreEmergency",
  reserve: "scoreReserve",
  cashflow: "scoreCashflow",
  debt: "scoreDebt",
  data: "scoreData",
};

function ScoreSummary({ score }: { score: ReadinessScore }) {
  const { t } = useLanguage();
  return (
    <section
      className="rounded-2xl border-2 border-black bg-white p-4"
      data-testid="readiness-score"
    >
      <p className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-extrabold">{t("scoreTitle")}</span>
        <span className="text-xl font-extrabold tabular-nums">
          {t("scoreOutOf", { score: score.total })}
        </span>
      </p>
      <div
        role="progressbar"
        aria-label={t("scoreTitle")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={score.total}
        className="mt-2 h-4 overflow-hidden rounded-full border-2 border-black bg-white"
      >
        <div className="h-full bg-[#2B70FA]" style={{ width: `${score.total}%` }} />
      </div>
      {score.capped && (
        <p className="mt-2 text-xs font-semibold">{t("scoreCapped", { score: score.total })}</p>
      )}
      <details className="mt-1">
        <summary className="min-h-11 cursor-pointer py-3 text-xs font-bold underline underline-offset-2">
          {t("scoreDetails")}
        </summary>
        <dl className="space-y-1">
          {score.parts.map((part) => (
            <div key={part.key} className="flex justify-between gap-3 text-xs">
              <dt>{t(SCORE_PART[part.key])}</dt>
              <dd className="shrink-0 font-bold tabular-nums">
                {part.points}/{part.max}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
}

function Check({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-1">{children}</dd>
    </div>
  );
}
function Value({ children }: { children: ReactNode }) {
  return <p className="break-words text-xl font-extrabold tabular-nums">{children}</p>;
}
function Detail({ children }: { children: ReactNode }) {
  return <p className="mt-1 break-words text-xs text-muted-foreground">{children}</p>;
}
