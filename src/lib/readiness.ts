/** Deterministic investment readiness: status, score and next step.
 *
 * Input is the read-only aggregate from public.money_health_snapshot(). Nothing here moves
 * money or changes the ledger. All arithmetic is in integer minor units; targets round up
 * and amounts suggested to the member round down, both to whole Rp1.000.
 *
 * This is a budgeting rule of thumb, not investment advice.
 */
import type { Horizon, RiskProfile } from "./asset-guide";
import {
  emergencyAdequacy,
  emergencyTarget,
  multiplierFor,
  type DependentsProfile,
  type Multiplier,
} from "./emergency-fund";
import { roundDownThousand, toMinor } from "./money";
import { dividePockets } from "./pockets";

export type { DependentsProfile, Multiplier };
export type Purpose = "operasional" | "darurat" | "tabungan" | "investasi";

export type MoneyProfile = {
  dependents_profile: DependentsProfile | null;
  manual_monthly_expense: number | null;
  has_high_interest_debt: boolean | null;
  custom_multiplier: Multiplier | null;
  manual_ef_target: number | null;
  risk_profile: RiskProfile | null;
  horizon: Horizon | null;
};

export type MoneySnapshot = {
  as_of: string;
  first_entry_date: string | null;
  last_activity_date: string | null;
  months: {
    month: string;
    income: number;
    outflow: number;
    expense_entries: number;
    negative_adjustments: number;
  }[];
  current_month: { month: string; outflow: number; invested: number };
  balances: Record<"auto" | Purpose, number>;
  total_money: number;
  archived_money: number;
  account_count: number;
  purposes: Record<string, Purpose>;
  profile: MoneyProfile | null;
};

export type ReadinessStatus = "unknown" | "not_ready" | "start_small" | "ready";

export type ReasonKey =
  | "readinessReasonNoAccounts"
  | "readinessReasonNoExpense"
  | "readinessReasonDebt"
  | "readinessReasonReserve"
  | "readinessReasonDeficit"
  | "readinessReasonBalancedFlow"
  | "readinessReasonEfLow"
  | "readinessReasonEfPartial"
  | "readinessReasonEfPartialNoRoom"
  | "readinessReasonEfNoHistory"
  | "readinessReasonDataWarnings"
  | "readinessReasonNothingLeft"
  | "readinessReasonReady";

export type WarningKey =
  | "readinessWarnMonths"
  | "readinessWarnStale"
  | "readinessWarnAdjustments"
  | "readinessWarnDebtUnknown"
  | "readinessWarnManualTarget";

export type StepKey =
  | "readinessStepAccount"
  | "readinessStepEstimate"
  | "readinessStepDebt"
  | "readinessStepReserve"
  | "readinessStepCashflow"
  | "readinessStepBuildEf"
  | "readinessStepHistory"
  | "readinessStepGradual"
  | "readinessStepAnswerDebt"
  | "readinessStepImproveData"
  | "readinessStepKeepSaving"
  | "readinessStepInvest";

/** Money parameters stay numbers so the screen can format or hide them. */
export type MessageParam = { money: number } | { count: number };
export type Message<K extends string> = { key: K; params: Record<string, MessageParam> };
export type StepAction = "add_account" | "settings" | "record" | null;

export type ScorePartKey = "emergency" | "reserve" | "cashflow" | "debt" | "data";
export type ReadinessScore = {
  /** 0 to 100, never above the ceiling of the status it belongs to. */
  total: number;
  /** True when a mandatory rule holds the total below the sum of the parts. */
  capped: boolean;
  parts: { key: ScorePartKey; points: number; max: number }[];
};

export type Assessment = {
  status: ReadinessStatus;
  /** Null when readiness cannot be judged. */
  score: ReadinessScore | null;
  reason: Message<ReasonKey>;
  warnings: Message<WarningKey>[];
  /** Null means "cannot be judged"; 0 is a computed zero. */
  safeAmount: number | null;
  nextStep: Message<StepKey> & { action: StepAction };
  monthlyExpense: number | null;
  expenseSource: "ledger" | "estimate" | null;
  validMonths: number;
  averageCashflow: number | null;
  multiplier: Multiplier;
  emergency: {
    target: number | null;
    current: number | null;
    shortfall: number | null;
    /** Hundredths of a percent, floored, so 99.99% never reads as 100%. */
    ratioBp: number | null;
  };
  reserve: { needed: number | null; funded: number | null };
  pockets: {
    daily: number | null;
    emergency: number | null;
    goals: number;
    investable: number | null;
    invested: number;
    /** Money not yet divided because monthly spending is unknown. */
    undivided: number;
  };
};

export const MIN_EXPENSE_ENTRIES = 5;
export const HISTORY_MONTHS = 3;
export const STALE_DAYS = 14;
/** The highest score each status can carry, so the number never contradicts the words. */
export const SCORE_CEILING = { not_ready: 49, start_small: 79, ready: 100 } as const;

const idr = (minor: number) => minor / 100;
const money = (minor: number): MessageParam => ({ money: idr(minor) });
const count = (n: number): MessageParam => ({ count: n });

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Usual monthly spending and surplus, in minor units, from months complete enough to trust. */
export function monthlyFigures(snapshot: MoneySnapshot) {
  // A month counts only when it is fully covered by history and has enough spending entries.
  const valid = snapshot.months.filter(
    (m) =>
      snapshot.first_entry_date !== null &&
      snapshot.first_entry_date <= m.month &&
      m.expense_entries >= MIN_EXPENSE_ENTRIES,
  );
  const validMonths = valid.length;
  const totalOutflow = valid.reduce((sum, m) => sum + toMinor(m.outflow), 0);
  const totalIncome = valid.reduce((sum, m) => sum + toMinor(m.income), 0);
  const totalNegative = valid.reduce((sum, m) => sum + toMinor(m.negative_adjustments), 0);
  const cashflow = validMonths ? Math.floor((totalIncome - totalOutflow) / validMonths) : null;

  let expense: number | null = validMonths ? Math.ceil(totalOutflow / validMonths) : null;
  let expenseSource: Assessment["expenseSource"] = validMonths ? "ledger" : null;
  const estimate = snapshot.profile?.manual_monthly_expense;
  if (!expense && estimate) {
    expense = toMinor(estimate);
    expenseSource = "estimate";
  }
  if (!expense) {
    expense = null;
    expenseSource = null;
  }
  return { validMonths, totalOutflow, totalNegative, cashflow, expense, expenseSource };
}

/** A readable summary of the same checks the status uses. It never decides the status.
 * Amounts are minor units; unknown inputs give no score rather than a zero. */
export function readinessScore({
  status,
  ratioBp,
  reserveNeeded,
  reserveFunded,
  cashflow,
  hasDebt,
  validMonths,
  dataProblem,
}: {
  status: ReadinessStatus;
  ratioBp: number | null;
  reserveNeeded: number | null;
  reserveFunded: number | null;
  cashflow: number | null;
  hasDebt: boolean | null;
  validMonths: number;
  /** Stale records, large corrections or an unusually low manual target. */
  dataProblem: boolean;
}): ReadinessScore | null {
  if (status === "unknown" || ratioBp === null || !reserveNeeded || reserveFunded === null)
    return null;
  const parts: ReadinessScore["parts"] = [
    { key: "emergency", points: Math.floor((40 * Math.min(ratioBp, 10_000)) / 10_000), max: 40 },
    { key: "reserve", points: Math.floor((15 * reserveFunded) / reserveNeeded), max: 15 },
    { key: "cashflow", points: cashflow !== null && cashflow > 0 ? 20 : 0, max: 20 },
    { key: "debt", points: hasDebt === false ? 15 : 0, max: 15 },
    {
      key: "data",
      points: dataProblem
        ? 0
        : Math.floor((10 * Math.min(validMonths, HISTORY_MONTHS)) / HISTORY_MONTHS),
      max: 10,
    },
  ];
  const sum = parts.reduce((total, part) => total + part.points, 0);
  const total = Math.min(sum, SCORE_CEILING[status]);
  return { total, capped: total < sum, parts };
}

export function assessReadiness(snapshot: MoneySnapshot): Assessment {
  const profile = snapshot.profile;
  const pool = toMinor(snapshot.balances.auto) + toMinor(snapshot.balances.operasional);
  const investedThisMonth = toMinor(snapshot.current_month.invested);
  const {
    validMonths: n,
    totalOutflow,
    totalNegative,
    cashflow,
    expense,
    expenseSource,
  } = monthlyFigures(snapshot);

  const multiplier = multiplierFor(profile);
  const manualTarget = profile?.manual_ef_target ? toMinor(profile.manual_ef_target) : null;
  const target = emergencyTarget(expense, profile);
  const division = dividePockets({
    balances: {
      pool,
      emergency: toMinor(snapshot.balances.darurat),
      goals: toMinor(snapshot.balances.tabungan),
      invested: toMinor(snapshot.balances.investasi),
    },
    spentThisMonth: toMinor(snapshot.current_month.outflow),
    monthlyExpense: expense,
    emergencyTarget: target,
  });
  const { reserveNeeded, reserveFunded, emergencyFill: fill, investable } = division;
  const efCurrent = division.emergency;
  const { ratioBp, shortfall, level } = emergencyAdequacy(efCurrent, target);

  const warnings: Assessment["warnings"] = [];
  if (n < HISTORY_MONTHS)
    warnings.push({
      key: "readinessWarnMonths",
      params: { have: count(n), need: count(HISTORY_MONTHS) },
    });
  const idle = snapshot.last_activity_date
    ? daysBetween(snapshot.last_activity_date, snapshot.as_of)
    : 0;
  if (idle > STALE_DAYS)
    warnings.push({ key: "readinessWarnStale", params: { days: count(idle) } });
  if (totalNegative > 0 && totalNegative * 10 > totalOutflow)
    warnings.push({ key: "readinessWarnAdjustments", params: { amount: money(totalNegative) } });
  if (profile?.has_high_interest_debt == null)
    warnings.push({ key: "readinessWarnDebtUnknown", params: {} });
  if (manualTarget !== null && expense !== null && manualTarget < expense * 3)
    warnings.push({ key: "readinessWarnManualTarget", params: { amount: money(expense * 3) } });

  const rupiah = (minor: number | null) => (minor === null ? null : idr(minor));
  const base = {
    warnings,
    monthlyExpense: rupiah(expense),
    expenseSource,
    validMonths: n,
    averageCashflow: rupiah(cashflow),
    multiplier,
    emergency: {
      target: rupiah(target),
      current: rupiah(efCurrent),
      shortfall: rupiah(shortfall),
      ratioBp,
    },
    reserve: { needed: rupiah(reserveNeeded), funded: rupiah(reserveFunded) },
    pockets: {
      daily: rupiah(division.daily),
      emergency: rupiah(division.emergency),
      goals: idr(division.goals),
      investable: rupiah(investable),
      invested: idr(division.invested),
      undivided: idr(division.undivided),
    },
  };
  const result = (
    status: ReadinessStatus,
    safe: number | null,
    reason: Assessment["reason"],
    nextStep: Assessment["nextStep"],
  ): Assessment => ({
    ...base,
    status,
    score: readinessScore({
      status,
      ratioBp,
      reserveNeeded,
      reserveFunded,
      cashflow,
      hasDebt: profile?.has_high_interest_debt ?? null,
      validMonths: n,
      // Months and the debt answer are scored on their own lines.
      dataProblem: warnings.some(
        (w) => w.key !== "readinessWarnMonths" && w.key !== "readinessWarnDebtUnknown",
      ),
    }),
    safeAmount: safe === null ? null : idr(safe),
    reason,
    nextStep,
  });
  // The first matching rule wins.
  if (snapshot.account_count === 0)
    return result(
      "unknown",
      null,
      { key: "readinessReasonNoAccounts", params: {} },
      { key: "readinessStepAccount", params: {}, action: "add_account" },
    );
  if (
    expense === null ||
    reserveNeeded === null ||
    reserveFunded === null ||
    efCurrent === null ||
    fill === null ||
    investable === null ||
    shortfall === null ||
    target === null
  )
    return result(
      "unknown",
      null,
      {
        key: "readinessReasonNoExpense",
        params: { min: count(MIN_EXPENSE_ENTRIES) },
      },
      { key: "readinessStepEstimate", params: {}, action: "settings" },
    );
  if (profile?.has_high_interest_debt)
    return result(
      "not_ready",
      0,
      { key: "readinessReasonDebt", params: {} },
      { key: "readinessStepDebt", params: {}, action: "settings" },
    );
  if (reserveFunded < reserveNeeded)
    return result(
      "not_ready",
      0,
      {
        key: "readinessReasonReserve",
        params: { available: money(pool), needed: money(reserveNeeded) },
      },
      {
        key: "readinessStepReserve",
        params: { amount: money(reserveNeeded - reserveFunded) },
        action: null,
      },
    );
  if (cashflow !== null && cashflow <= 0)
    return result(
      "not_ready",
      0,
      cashflow < 0
        ? { key: "readinessReasonDeficit", params: { amount: money(-cashflow) } }
        : { key: "readinessReasonBalancedFlow", params: {} },
      { key: "readinessStepCashflow", params: {}, action: "record" },
    );
  const efParams = {
    current: money(efCurrent),
    target: money(target),
  };
  if (level === "below_half")
    return result(
      "not_ready",
      0,
      { key: "readinessReasonEfLow", params: efParams },
      { key: "readinessStepBuildEf", params: { amount: money(shortfall) }, action: null },
    );
  if (level === "partial") {
    if (cashflow === null)
      return result(
        "not_ready",
        0,
        { key: "readinessReasonEfNoHistory", params: efParams },
        { key: "readinessStepHistory", params: {}, action: "record" },
      );
    // 20% of the usual monthly surplus, less what already went in this month, and never
    // more than the spare money actually sitting outside the emergency accounts.
    const share = Math.max(Math.floor(cashflow / 5) - investedThisMonth, 0);
    const safe = roundDownThousand(Math.min(share, fill));
    return result(
      "start_small",
      safe,
      {
        key: safe > 0 ? "readinessReasonEfPartial" : "readinessReasonEfPartialNoRoom",
        params: efParams,
      },
      {
        key: safe > 0 ? "readinessStepGradual" : "readinessStepBuildEf",
        params: { amount: money(safe > 0 ? safe : shortfall) },
        action: null,
      },
    );
  }
  if (warnings.length)
    return result(
      "start_small",
      roundDownThousand(Math.floor(investable / 2)),
      { key: "readinessReasonDataWarnings", params: efParams },
      profile?.has_high_interest_debt == null
        ? { key: "readinessStepAnswerDebt", params: {}, action: "settings" }
        : { key: "readinessStepImproveData", params: {}, action: "record" },
    );
  if (roundDownThousand(investable) === 0)
    return result(
      "start_small",
      0,
      { key: "readinessReasonNothingLeft", params: efParams },
      { key: "readinessStepKeepSaving", params: {}, action: null },
    );
  return result(
    "ready",
    roundDownThousand(investable),
    { key: "readinessReasonReady", params: efParams },
    { key: "readinessStepInvest", params: {}, action: null },
  );
}
