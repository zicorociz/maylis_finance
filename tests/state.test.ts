import { test } from "node:test";
import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { clearPrivateState, refreshMoneyQueries, MONEY_QUERY_ROOTS } from "../src/lib/cache.ts";
import { restorationIsCurrent } from "../src/lib/auth-state.ts";
import { mapDashboard } from "../src/lib/contracts.ts";
const valid = {
  from: "2026-09-01",
  to: "2026-09-17",
  as_of: "2026-09-17",
  total_money: "895.00",
  starting_money: "1000.00",
  ending_money: "895.00",
  income: "0",
  interest: "0",
  spending: "0",
  fees: "5",
  fee_breakdown: { bank_fees: "0", transaction_fees: "0", transfer_fees: "5" },
  opening_additions: "0",
  adjustments: "0",
  operating_change: "-5",
  net_change: "-5",
  reconciliation_gap: "-100",
  transfers_total: "100",
  cash_out: "0",
  cash_in: "0",
  spending_by_category: [],
  spending_by_day: [],
  interest_by_account: [],
};
test("FIN-06 a real disagreement is retained instead of hidden", () => {
  const mapped = mapDashboard(valid);
  assert.equal(mapped.endingMoney, 895);
  assert.equal(mapped.reconciliationGap, -100);
  assert.throws(() => mapDashboard({ ...valid, reconciliation_gap: "0" }));
});
test("APP-03 missing malformed and NaN responses are errors, never zero", () => {
  for (const v of [null, {}, { ...valid, total_money: null }, { ...valid, income: "NaN" }])
    assert.throws(() => mapDashboard(v));
});
test("APP-01 every relevant financial query and period is invalidated", async () => {
  const q = new QueryClient();
  for (const k of MONEY_QUERY_ROOTS) {
    q.setQueryData([k, "user-a", "period-1"], 1);
    q.setQueryData([k, "user-a", "period-2"], 2);
  }
  assert.equal(await refreshMoneyQueries(q), true);
  for (const k of MONEY_QUERY_ROOTS)
    for (const p of ["period-1", "period-2"])
      assert.equal(q.getQueryState([k, "user-a", p])?.isInvalidated, true);
  q.clear();
});
test("APP-04 identity transition clears all private caches", () => {
  const q = new QueryClient();
  q.setQueryData(["categories", "user-a"], ["private"]);
  q.setQueryData(["dashboard", "user-a"], 100);
  clearPrivateState(q);
  assert.equal(q.getQueryCache().getAll().length, 0);
});
test("Auth restoration cannot supersede a newer auth event or unmount", () => {
  assert.equal(restorationIsCurrent(1, 2, true), false);
  assert.equal(restorationIsCurrent(1, 1, false), false);
  assert.equal(restorationIsCurrent(1, 1, true), true);
});

test("Step 1 dashboards with only some fee channels parse; absent channels are zero", () => {
  const mapped = mapDashboard({
    ...valid,
    reconciliation_gap: "-100.00",
    fee_by_kind: { other: "5.00" },
  });
  assert.equal(mapped.feeByKind.other, 5);
  assert.equal(mapped.feeByKind.bi_fast, 0);
  assert.equal(mapped.feeByKind.atm, 0);
  assert.equal(mapDashboard({ ...valid, fee_by_kind: {} }).feeByKind.online, 0);
  assert.throws(() => mapDashboard({ ...valid, fee_by_kind: { other: "NaN" } }));
});
