import { test } from "node:test";
import assert from "node:assert/strict";
import { dividePockets, monthReserve, type PocketDivision } from "../src/lib/pockets.ts";

// All amounts below are minor units (sen).
const rp = (rupiah: number) => rupiah * 100;
const total = (d: PocketDivision) =>
  (d.daily ?? 0) + (d.emergency ?? 0) + d.goals + (d.investable ?? 0) + d.invested + d.undivided;
const divide = (
  balances: Partial<Parameters<typeof dividePockets>[0]["balances"]>,
  extra: Partial<Parameters<typeof dividePockets>[0]> = {},
) =>
  dividePockets({
    balances: { pool: 0, emergency: 0, goals: 0, invested: 0, ...balances },
    spentThisMonth: 0,
    monthlyExpense: rp(5_000_000),
    emergencyTarget: rp(30_000_000),
    ...extra,
  });

test("this month comes first, but never less than a quarter of a usual month", () => {
  assert.equal(monthReserve(rp(5_000_000), 0), rp(5_000_000));
  assert.equal(monthReserve(rp(5_000_000), rp(3_500_000)), rp(1_500_000));
  assert.equal(monthReserve(rp(5_000_000), rp(9_000_000)), rp(1_250_000));
  assert.equal(monthReserve(rp(5_000_001), 0), rp(5_001_000));
});

test("a new member with no money and no history gets no invented amounts", () => {
  const d = divide({}, { monthlyExpense: null, emergencyTarget: null });
  assert.equal(d.daily, null);
  assert.equal(d.emergency, null);
  assert.equal(d.investable, null);
  assert.equal(d.undivided, 0);
});

test("partial emergency fund: everything spare goes there, nothing is investable", () => {
  const d = divide({ pool: rp(13_500_000) }, { spentThisMonth: rp(3_500_000) });
  assert.equal(d.daily, rp(1_500_000));
  assert.equal(d.emergency, rp(12_000_000));
  assert.equal(d.investable, 0);
});

test("full emergency fund: the rest is investable and dedicated accounts stay put", () => {
  const d = divide(
    { pool: rp(20_000_000), emergency: rp(29_000_000), goals: rp(2_000_000), invested: rp(7) },
    { spentThisMonth: rp(3_500_000) },
  );
  assert.equal(d.emergencyFill, rp(1_000_000));
  assert.equal(d.emergency, rp(30_000_000));
  assert.equal(d.investable, rp(17_500_000));
  assert.equal(d.goals, rp(2_000_000));
  assert.equal(d.invested, rp(7));
});

test("the pockets add up to the balances in every combination, to the sen", () => {
  const amounts = [0, 1, 33, rp(1_500_000) - 1, rp(31_500_000) + 7, 99_999_999_999];
  for (const pool of amounts)
    for (const emergency of amounts)
      for (const monthlyExpense of [null, rp(5_000_000)]) {
        const d = divide(
          { pool, emergency, goals: 11, invested: 13 },
          { monthlyExpense, emergencyTarget: monthlyExpense && rp(30_000_000) },
        );
        assert.equal(total(d), pool + emergency + 24, `${pool}/${emergency}`);
        for (const value of [d.daily, d.emergency, d.investable])
          assert.ok(value === null || (Number.isSafeInteger(value) && value >= 0));
      }
});
