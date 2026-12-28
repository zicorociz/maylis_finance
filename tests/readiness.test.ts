import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assessReadiness,
  SCORE_CEILING,
  type MoneyProfile,
  type MoneySnapshot,
} from "../src/lib/readiness.ts";

const profile = (extra: Partial<MoneyProfile> = {}): MoneyProfile => ({
  dependents_profile: "supporting",
  manual_monthly_expense: null,
  has_high_interest_debt: false,
  custom_multiplier: null,
  manual_ef_target: null,
  risk_profile: null,
  horizon: null,
  ...extra,
});

/** Three complete months: Rp8 jt in, Rp5 jt out. Rp3,5 jt already spent this month. */
function snapshot(
  balances: Partial<MoneySnapshot["balances"]> = {},
  extra: Partial<MoneySnapshot> = {},
): MoneySnapshot {
  const all = { auto: 0, operasional: 0, darurat: 0, tabungan: 0, investasi: 0, ...balances };
  return {
    as_of: "2026-12-20",
    first_entry_date: "2026-01-01",
    last_activity_date: "2026-12-19",
    months: ["2026-09-01", "2026-10-01", "2026-11-01"].map((month) => ({
      month,
      income: 8_000_000,
      outflow: 5_000_000,
      expense_entries: 12,
      negative_adjustments: 0,
    })),
    current_month: { month: "2026-12-01", outflow: 3_500_000, invested: 0 },
    balances: all,
    total_money: Object.values(all).reduce((a, b) => a + b, 0),
    archived_money: 0,
    account_count: 2,
    purposes: {},
    profile: profile(),
    ...extra,
  };
}
const months = (patch: Partial<MoneySnapshot["months"][number]>) =>
  snapshot().months.map((m) => ({ ...m, ...patch }));

test("13,5 jt: reserve first, then a 40% emergency fund is not ready", () => {
  const a = assessReadiness(snapshot({ auto: 13_500_000 }));
  assert.equal(a.status, "not_ready");
  assert.equal(a.reason.key, "readinessReasonEfLow");
  assert.equal(a.safeAmount, 0);
  assert.equal(a.pockets.daily, 1_500_000);
  assert.equal(a.pockets.emergency, 12_000_000);
  assert.equal(a.pockets.investable, 0);
  assert.equal(a.emergency.target, 30_000_000);
  assert.equal(a.emergency.ratioBp, 4_000);
  assert.equal(a.emergency.shortfall, 18_000_000);
});

test("39 jt: full emergency fund with complete data is ready for the remainder", () => {
  const a = assessReadiness(snapshot({ auto: 39_000_000 }));
  assert.equal(a.status, "ready");
  assert.equal(a.safeAmount, 7_500_000);
  assert.equal(a.emergency.ratioBp, 10_000);
  assert.deepEqual(a.warnings, []);
});

test("pockets always add up to the real balances", () => {
  const s = snapshot({
    auto: 20_000_000.25,
    operasional: 1_000_000,
    darurat: 40_000_000,
    tabungan: 2_000_000,
    investasi: 5_000_000,
  });
  const p = assessReadiness(s).pockets;
  const sum = p.daily! + p.emergency! + p.goals + p.investable! + p.invested + p.undivided;
  assert.equal(Math.round(sum * 100), Math.round(s.total_money * 100));
  // Money above the target stays in the emergency pocket, not in the investable one.
  assert.equal(p.emergency, 40_000_000);
  assert.equal(p.investable, 19_500_000.25);
});

test("no spending history and no estimate cannot be judged, and shows no fake zero", () => {
  const a = assessReadiness(
    snapshot({ auto: 0, darurat: 500 }, { months: months({ expense_entries: 4 }) }),
  );
  assert.equal(a.status, "unknown");
  assert.equal(a.safeAmount, null);
  assert.equal(a.monthlyExpense, null);
  assert.equal(a.emergency.ratioBp, null);
  assert.equal(a.pockets.daily, null);
  assert.equal(a.pockets.investable, null);
  assert.equal(a.pockets.undivided, 500);
});

test("an account-less member is asked to add an account", () => {
  const a = assessReadiness(snapshot({}, { account_count: 0 }));
  assert.equal(a.status, "unknown");
  assert.equal(a.nextStep.action, "add_account");
});

test("a month only counts when history covers it from the first day", () => {
  const a = assessReadiness(snapshot({ auto: 39_000_000 }, { first_entry_date: "2026-09-02" }));
  assert.equal(a.validMonths, 2);
  assert.equal(a.status, "start_small");
  assert.equal(a.reason.key, "readinessReasonDataWarnings");
  assert.equal(a.safeAmount, 3_750_000);
});

test("an estimate supports a first judgement but never a partial-fund investment", () => {
  const extra = {
    months: months({ expense_entries: 0, outflow: 0, income: 0 }),
    first_entry_date: null,
    profile: profile({ manual_monthly_expense: 5_000_000 }),
  };
  const partial = assessReadiness(snapshot({ auto: 20_000_000 }, extra));
  assert.equal(partial.expenseSource, "estimate");
  assert.equal(partial.status, "not_ready");
  assert.equal(partial.reason.key, "readinessReasonEfNoHistory");
  const full = assessReadiness(snapshot({ auto: 39_000_000 }, extra));
  assert.equal(full.status, "start_small");
});

test("high-interest debt, short reserve and deficit each block investing", () => {
  const debt = assessReadiness(
    snapshot({ auto: 99_000_000 }, { profile: profile({ has_high_interest_debt: true }) }),
  );
  assert.equal(debt.reason.key, "readinessReasonDebt");
  // Money parked in investments cannot pay this month's bills.
  const reserve = assessReadiness(snapshot({ investasi: 99_000_000, auto: 1_000_000 }));
  assert.equal(reserve.reason.key, "readinessReasonReserve");
  assert.deepEqual(reserve.nextStep.params, { amount: { money: 500_000 } });
  const deficit = assessReadiness(
    snapshot({ auto: 99_000_000 }, { months: months({ income: 4_000_000 }) }),
  );
  assert.equal(deficit.reason.key, "readinessReasonDeficit");
  assert.deepEqual(deficit.reason.params, { amount: { money: 1_000_000 } });
  for (const a of [debt, reserve, deficit]) {
    assert.equal(a.status, "not_ready");
    assert.equal(a.safeAmount, 0);
  }
});

test("50% to under 100% allows 20% of the monthly surplus, less what already went in", () => {
  // 1,5 jt reserve + 15 jt = exactly 50% of the 30 jt target.
  const half = assessReadiness(snapshot({ auto: 16_500_000 }));
  assert.equal(half.status, "start_small");
  assert.equal(half.safeAmount, 600_000);
  const below = assessReadiness(snapshot({ auto: 16_499_999.99 }));
  assert.equal(below.status, "not_ready");
  const already = assessReadiness(
    snapshot(
      { auto: 16_500_000 },
      { current_month: { month: "2026-12-01", outflow: 3_500_000, invested: 450_000 } },
    ),
  );
  assert.equal(already.safeAmount, 150_000);
});

test("never suggests investing money that sits in the emergency accounts", () => {
  const a = assessReadiness(snapshot({ operasional: 1_500_000, darurat: 20_000_000 }));
  assert.equal(a.status, "start_small");
  assert.equal(a.safeAmount, 0);
  assert.equal(a.reason.key, "readinessReasonEfPartialNoRoom");
});

test("99.99% never shows or behaves as 100%", () => {
  const a = assessReadiness(snapshot({ auto: 31_499_999.99 }));
  assert.equal(a.emergency.ratioBp, 9_999);
  assert.equal(a.status, "start_small");
});

test("full fund with nothing spare waits", () => {
  const a = assessReadiness(snapshot({ auto: 31_500_999 }));
  assert.equal(a.status, "start_small");
  assert.equal(a.reason.key, "readinessReasonNothingLeft");
  assert.equal(a.safeAmount, 0);
});

test("stale, adjusted or unanswered data lowers ready to gradual", () => {
  const cases: [Partial<MoneySnapshot>, string][] = [
    [{ last_activity_date: "2026-12-05" }, "readinessWarnStale"],
    [{ months: months({ negative_adjustments: 600_000 }) }, "readinessWarnAdjustments"],
    [{ profile: profile({ has_high_interest_debt: null }) }, "readinessWarnDebtUnknown"],
    [{ profile: profile({ manual_ef_target: 1_000_000 }) }, "readinessWarnManualTarget"],
  ];
  for (const [extra, warning] of cases) {
    const a = assessReadiness(snapshot({ auto: 39_000_000 }, extra));
    assert.equal(a.status, "start_small", warning);
    assert.ok(
      a.warnings.some((w) => w.key === warning),
      warning,
    );
  }
  assert.equal(
    assessReadiness(snapshot({ auto: 39_000_000 }, { last_activity_date: "2026-12-06" })).status,
    "ready",
  );
});

test("targets round up and suggestions round down to Rp1.000", () => {
  const a = assessReadiness(
    snapshot(
      { auto: 50_000_999 },
      { months: months({ outflow: 5_000_000.01, income: 8_000_000 }) },
    ),
  );
  assert.equal(a.emergency.target, 30_001_000);
  assert.equal(a.reserve.needed, 1_501_000);
  assert.equal(a.safeAmount! % 1000, 0);
  assert.ok(a.safeAmount! <= a.pockets.investable!);
});

test("the largest supported balances stay exact", () => {
  const a = assessReadiness(snapshot({ auto: 999_999_999_999.99 }));
  assert.equal(a.status, "ready");
  assert.equal(a.pockets.investable, 999_968_499_999.99);
});

test("a brand-new member with an account and no entries is unknown, never zero", () => {
  const a = assessReadiness(
    snapshot(
      {},
      {
        first_entry_date: null,
        last_activity_date: null,
        months: months({ income: 0, outflow: 0, expense_entries: 0 }),
        current_month: { month: "2026-12-01", outflow: 0, invested: 0 },
        account_count: 1,
        profile: null,
      },
    ),
  );
  assert.equal(a.status, "unknown");
  assert.equal(a.score, null);
  assert.equal(a.safeAmount, null);
  assert.equal(a.averageCashflow, null);
  assert.equal(a.emergency.target, null);
  assert.equal(a.pockets.emergency, null);
});

test("the score follows the checks and never contradicts the status", () => {
  const ready = assessReadiness(snapshot({ auto: 39_000_000 }));
  assert.equal(ready.score!.total, 100);
  assert.equal(ready.score!.capped, false);
  assert.deepEqual(
    ready.score!.parts.map((p) => [p.key, p.points, p.max]),
    [
      ["emergency", 40, 40],
      ["reserve", 15, 15],
      ["cashflow", 20, 20],
      ["debt", 15, 15],
      ["data", 10, 10],
    ],
  );
  // A 40% emergency fund: 16 + 15 + 20 + 15 + 10 = 76, but not ready is at most 49.
  const low = assessReadiness(snapshot({ auto: 13_500_000 }));
  assert.equal(low.score!.total, SCORE_CEILING.not_ready);
  assert.equal(low.score!.capped, true);
  const debt = assessReadiness(
    snapshot({ auto: 99_000_000 }, { profile: profile({ has_high_interest_debt: true }) }),
  );
  assert.equal(debt.score!.total, 49);
  const partial = assessReadiness(snapshot({ auto: 16_500_000 }));
  assert.equal(partial.status, "start_small");
  assert.equal(partial.score!.total, SCORE_CEILING.start_small);
  // Negative cash flow scores nothing for that line.
  const deficit = assessReadiness(
    snapshot({ auto: 1_500_000 }, { months: months({ income: 4_000_000 }) }),
  );
  assert.equal(deficit.score!.parts.find((p) => p.key === "cashflow")!.points, 0);
  assert.equal(deficit.score!.total, 15 + 15 + 10);
  assert.equal(deficit.score!.capped, false);
});

test("sen never drift: many small balances divide exactly", () => {
  const a = assessReadiness(snapshot({ auto: 0.1, operasional: 0.2, investasi: 0.7 }));
  assert.equal(a.reserve.funded, 0.3);
  assert.equal(a.pockets.invested, 0.7);
});
