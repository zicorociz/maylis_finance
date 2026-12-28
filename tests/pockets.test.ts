import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  accountsCovering,
  allocationExcess,
  derivePockets,
  simulatePurchase,
  spendingPeriod,
  withoutExpense,
  type PocketInput,
} from "../src/lib/pockets.ts";
import { mapPocketSummary } from "../src/lib/contracts.ts";
import { todayISO, toMinor } from "../src/lib/money.ts";

/** The approved example: Rp10 jt in total, 28 December, four days left. */
const example = (extra: Partial<PocketInput> = {}): PocketInput => ({
  totalMoney: 10_000_000,
  emergency: 5_000_000,
  savings: 3_000_000,
  daysLeft: 4,
  ...extra,
});
const figures = (r: ReturnType<typeof simulatePurchase>) =>
  r.after && [r.after.total, r.after.emergency, r.after.savings, r.after.monthly, r.after.daily];

test("four pockets from the approved example", () => {
  assert.deepEqual(derivePockets(example()), {
    total: 10_000_000,
    emergency: 5_000_000,
    savings: 3_000_000,
    monthly: 2_000_000,
    daily: 500_000,
    shortage: 0,
  });
});

test("one day left gives the whole month; days round down to whole Rupiah", () => {
  assert.equal(derivePockets(example({ daysLeft: 1 })).daily, 2_000_000);
  assert.equal(derivePockets(example({ daysLeft: 31 })).daily, 64_516);
  assert.equal(derivePockets(example({ daysLeft: 3 })).daily, 666_666);
  assert.equal(derivePockets(example({ totalMoney: 8_000_030.99, daysLeft: 31 })).daily, 0);
  assert.equal(derivePockets(example({ totalMoney: 8_000_031, daysLeft: 31 })).daily, 1);
  for (const daysLeft of [0, -1, 1.5, NaN])
    assert.throws(() => derivePockets(example({ daysLeft })));
});

test("setting aside more than the total shows a shortage and Rp0, never a negative", () => {
  const p = derivePockets(example({ totalMoney: 7_700_000 }));
  assert.deepEqual([p.monthly, p.daily, p.shortage], [0, 0, 300_000]);
});

test("no money at all is a real zero", () => {
  const p = derivePockets({ totalMoney: 0, emergency: 0, savings: 0, daysLeft: 10 });
  assert.deepEqual([p.monthly, p.daily, p.shortage], [0, 0, 0]);
});

test("sen never drift, up to the largest supported total", () => {
  assert.equal(
    derivePockets({ totalMoney: 0.3, emergency: 0.1, savings: 0.2, daysLeft: 1 }).monthly,
    0,
  );
  const max = 9_000_000_000_000; // the server's wealth ceiling
  for (const daysLeft of [1, 3, 7, 28, 31])
    for (const totalMoney of [0.01, 1_000.1, 1_234_567.89, 999_999_999_999.99, max])
      for (const share of [0, 0.01, 1_000.1]) {
        if (share * 2 > totalMoney) continue;
        const p = derivePockets({ totalMoney, emergency: share, savings: share, daysLeft });
        assert.equal(
          toMinor(p.monthly) + toMinor(p.emergency) + toMinor(p.savings),
          toMinor(totalMoney),
        );
        const daily = BigInt(p.daily) * 100n * BigInt(daysLeft);
        assert.ok(Number.isInteger(p.daily) && daily <= BigInt(toMinor(p.monthly)));
        assert.ok(daily + 100n * BigInt(daysLeft) > BigInt(toMinor(p.monthly)));
      }
});

test("buying for Rp800.000 changes only the paying pocket", () => {
  const buy = (source: "bulanan" | "tabungan" | "darurat") =>
    simulatePurchase(example(), { amount: 800_000, source });
  assert.deepEqual(figures(buy("bulanan")), [9_200_000, 5_000_000, 3_000_000, 1_200_000, 300_000]);
  assert.deepEqual(figures(buy("tabungan")), [9_200_000, 5_000_000, 2_200_000, 2_000_000, 500_000]);
  assert.deepEqual(figures(buy("darurat")), [9_200_000, 4_200_000, 3_000_000, 2_000_000, 500_000]);
  assert.equal(buy("bulanan").status, "ok");
  assert.equal(buy("bulanan").before.monthly, 2_000_000);
});

test("monthly over budget: Rp0 per day and the exact shortage", () => {
  const exact = simulatePurchase(example(), { amount: 2_000_000, source: "bulanan" });
  assert.equal(exact.status, "ok");
  assert.equal(exact.after!.daily, 0);
  const over = simulatePurchase(example(), { amount: 2_300_000, source: "bulanan" });
  assert.equal(over.status, "over_budget");
  assert.deepEqual([over.after!.monthly, over.after!.daily, over.after!.shortage], [0, 0, 300_000]);
});

test("savings too small, fee included, and not enough money at all", () => {
  const short = simulatePurchase(example(), { amount: 3_500_000, source: "tabungan" });
  assert.deepEqual(
    [short.status, short.after, "missing" in short && short.missing],
    ["pocket_short", null, 500_000],
  );
  const fee = simulatePurchase(example(), { amount: 3_000_000, fee: 0.01, source: "tabungan" });
  assert.equal("missing" in fee && fee.missing, 0.01);
  const all = simulatePurchase(example(), { amount: 3_000_000, source: "tabungan" });
  assert.equal(all.after!.savings, 0);
  const broke = simulatePurchase(example(), { amount: 10_000_001, source: "bulanan" });
  assert.deepEqual([broke.status, "missing" in broke && broke.missing], ["money_short", 1]);
  for (const amount of [0, -1, NaN, 0.001])
    assert.throws(() => simulatePurchase(example(), { amount, source: "bulanan" }));
  assert.throws(() => simulatePurchase(example(), { amount: 1, fee: -1, source: "bulanan" }));
});

test("paying from savings while already short leaves the shortage unchanged", () => {
  const r = simulatePurchase(example({ totalMoney: 7_700_000 }), {
    amount: 100_000,
    source: "tabungan",
  });
  assert.equal(r.status, "over_budget");
  assert.equal(r.after!.shortage, 300_000);
});

test("a split over the total is refused, lowering is always allowed", () => {
  const now = example();
  assert.equal(allocationExcess(now, { emergency: 6_000_000, savings: 4_000_000 }), 0);
  assert.equal(allocationExcess(now, { emergency: 6_000_000, savings: 4_000_000.01 }), 0.01);
  const short = example({ totalMoney: 7_700_000 });
  assert.equal(allocationExcess(short, { emergency: 5_000_000, savings: 2_900_000 }), 0);
  assert.equal(allocationExcess(short, { emergency: 5_000_000, savings: 3_000_001 }), 300_001);
});

test("only an active account with enough balance can pay", () => {
  const accounts = [
    { name: "BCA", balance: 6_500_000, is_active: true },
    { name: "GoPay", balance: 350_000, is_active: true },
    { name: "Old", balance: 9_000_000, is_active: false },
  ];
  assert.deepEqual(
    accountsCovering(accounts, 800_000).map((a) => a.name),
    ["BCA"],
  );
  assert.equal(accountsCovering(accounts, 350_000).length, 2);
});

const cases = JSON.parse(fs.readFileSync("tests/pocket-periods.json", "utf8")) as {
  today: string;
  payday: number | null;
  start: string;
  end: string;
  daysLeft: number;
}[];
test("spending periods match the cases PostgreSQL also passes (PK-10)", () => {
  for (const { today, payday, ...expected } of cases)
    assert.deepEqual(spendingPeriod(today, payday), expected, `${today}/${payday}`);
});

test("every payday tiles two years without gaps or overlaps", () => {
  for (let payday = 1; payday <= 31; payday++) {
    let previous = spendingPeriod("2027-01-01", payday);
    for (let day = Date.UTC(2027, 0, 2); day < Date.UTC(2029, 0, 1); day += 86_400_000) {
      const p = spendingPeriod(new Date(day).toISOString().slice(0, 10), payday);
      if (previous.daysLeft > 1)
        assert.deepEqual(p, { ...previous, daysLeft: previous.daysLeft - 1 });
      else {
        assert.equal(Date.parse(p.start), Date.parse(previous.end) + 86_400_000);
        assert.ok(p.daysLeft >= 28 && p.daysLeft <= 31);
      }
      previous = p;
    }
  }
  assert.throws(() => spendingPeriod("2027-02-30", null));
  for (const payday of [0, 32, 1.5]) assert.throws(() => spendingPeriod("2027-01-01", payday));
});

test("the month turns at midnight in Jakarta, not UTC", () => {
  const at = (instant: string, payday: number | null = null) =>
    spendingPeriod(todayISO(new Date(instant)), payday);
  assert.equal(at("2026-12-31T16:59:59Z").daysLeft, 1);
  assert.deepEqual(at("2026-12-31T17:00:00Z"), {
    start: "2027-01-01",
    end: "2027-01-31",
    daysLeft: 31,
  });
  assert.equal(at("2026-12-24T16:59:59Z", 25).daysLeft, 1);
  assert.equal(at("2026-12-24T17:00:00Z", 25).start, "2026-12-25");
});

const response = (extra: object = {}) => ({
  as_of: "2026-12-28",
  period_start: "2026-12-01",
  period_end: "2026-12-31",
  days_left: 4,
  configured: true,
  account_count: 3,
  total_money: "10000000.00",
  emergency: "5000000.00",
  savings: "3000000",
  spent_today: "0",
  spent_period: "0",
  first_entry_date: null,
  months: ["2026-09-01", "2026-10-01", "2026-11-01"].map((month) => ({
    month,
    outflow: "0",
    expense_entries: 0,
  })),
  profile: null,
  ...extra,
});
test("the server response is strict: malformed or impossible figures are errors, never zero", () => {
  assert.equal(derivePockets(mapPocketSummary(response())).daily, 500_000);
  for (const bad of [
    { total_money: "NaN" },
    { savings: null },
    { emergency: "-1" },
    { days_left: 0 },
    { days_left: 5 },
    { period_start: "2026-12-29" },
    { months: [] },
    { extra: 1 },
  ])
    assert.throws(() => mapPocketSummary(response(bad)), JSON.stringify(bad));
});

test("undoing a recorded expense restores the figures before it", () => {
  for (const source of ["bulanan", "tabungan", "darurat"] as const) {
    const after = simulatePurchase(example(), { amount: 799_999.9, fee: 0.1, source }).after!;
    const restored = withoutExpense(
      { ...after, totalMoney: after.total, daysLeft: 4 },
      { amount: 799_999.9, fee: 0.1, source },
    );
    assert.deepEqual(derivePockets(restored), derivePockets(example()), source);
  }
});
