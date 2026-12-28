import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emergencyAdequacy,
  emergencyTarget,
  multiplierFor,
  usualMonthlyExpense,
  type EmergencySettings,
} from "../src/lib/emergency-fund.ts";

const settings = (extra: Partial<EmergencySettings> = {}): EmergencySettings => ({
  dependents_profile: null,
  custom_multiplier: null,
  manual_ef_target: null,
  ...extra,
});

test("dependants set the multiplier and the Pro choice overrides it", () => {
  assert.equal(multiplierFor(null), 6);
  assert.equal(multiplierFor(settings()), 6);
  assert.equal(multiplierFor(settings({ dependents_profile: "single" })), 3);
  assert.equal(multiplierFor(settings({ dependents_profile: "supporting" })), 6);
  assert.equal(multiplierFor(settings({ dependents_profile: "family" })), 9);
  assert.equal(multiplierFor(settings({ dependents_profile: "irregular" })), 12);
  assert.equal(
    multiplierFor(settings({ dependents_profile: "single", custom_multiplier: 12 })),
    12,
  );
});

test("the target rounds up to Rp1.000, a manual amount wins, unknown stays unknown", () => {
  // Rp5.000.000,01 x 6 = Rp30.000.000,06 -> Rp30.001.000 (minor units).
  assert.equal(emergencyTarget(500_000_001, settings()), 3_000_100_000);
  assert.equal(emergencyTarget(500_000_000, settings()), 3_000_000_000);
  assert.equal(emergencyTarget(null, settings()), null);
  assert.equal(emergencyTarget(null, settings({ manual_ef_target: 1_000_000.5 })), 100_000_050);
});

test("partial and full funds, with exact boundaries", () => {
  assert.deepEqual(emergencyAdequacy(1_200, 3_000), {
    ratioBp: 4_000,
    shortfall: 1_800,
    level: "below_half",
  });
  assert.equal(emergencyAdequacy(1_499, 3_000).level, "below_half");
  assert.equal(emergencyAdequacy(1_500, 3_000).level, "partial");
  assert.equal(emergencyAdequacy(2_999, 3_000).level, "partial");
  assert.deepEqual(emergencyAdequacy(3_000, 3_000), {
    ratioBp: 10_000,
    shortfall: 0,
    level: "full",
  });
  assert.equal(emergencyAdequacy(6_000, 3_000).ratioBp, 20_000);
  assert.equal(emergencyAdequacy(0, 3_000).ratioBp, 0);
});

test("unknown inputs give no ratio and large amounts stay exact", () => {
  assert.equal(emergencyAdequacy(null, 3_000).level, "unknown");
  assert.equal(emergencyAdequacy(1, null).ratioBp, null);
  const max = 99_999_999_999_999; // Rp999.999.999.999,99 in minor units
  assert.equal(emergencyAdequacy(max - 1, max).ratioBp, 9_999);
  assert.equal(emergencyAdequacy(max, max).ratioBp, 10_000);
});

test("usual spending needs full months with enough entries, else the estimate, else unknown", () => {
  const month = (m: string, outflow: number, expenseEntries = 5) => ({
    month: m,
    outflow,
    expenseEntries,
  });
  const months = [
    month("2026-09-01", 4_000_000),
    month("2026-10-01", 5_000_000.01),
    month("2026-11-01", 9_000_000, 4),
  ];
  assert.deepEqual(usualMonthlyExpense({ firstEntryDate: "2026-09-01", months, estimate: 1 }), {
    amount: 450_000_001,
    source: "ledger",
    months: 2,
  });
  assert.equal(
    usualMonthlyExpense({ firstEntryDate: "2026-09-02", months, estimate: null }).months,
    1,
  );
  assert.deepEqual(usualMonthlyExpense({ firstEntryDate: null, months, estimate: 2_000_000 }), {
    amount: 200_000_000,
    source: "estimate",
    months: 0,
  });
  assert.equal(usualMonthlyExpense({ firstEntryDate: null, months, estimate: null }).amount, null);
});
