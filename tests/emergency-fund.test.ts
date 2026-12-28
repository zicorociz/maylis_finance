import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emergencyAdequacy,
  emergencyTarget,
  multiplierFor,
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
