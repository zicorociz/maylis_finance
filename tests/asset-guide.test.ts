import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allocateAssetClasses,
  ASSET_MIX,
  HORIZONS,
  RISK_PROFILES,
  splitByPercent,
  type RiskProfile,
} from "../src/lib/asset-guide.ts";

const amounts = (risk: RiskProfile, amount = 7_500_000) =>
  allocateAssetClasses(amount, risk, "y1_3").items.map((i) => i.amount);
const sen = (values: (number | null)[]) =>
  values.reduce<number>((sum, v) => sum + Math.round(v! * 100), 0);

test("conservative, moderate and aggressive follow the approved table", () => {
  assert.deepEqual(amounts("conservative"), [4_500_000, 3_000_000, 0]);
  assert.deepEqual(amounts("moderate"), [3_000_000, 3_750_000, 750_000]);
  assert.deepEqual(amounts("aggressive"), [2_250_000, 3_750_000, 1_500_000]);
  assert.deepEqual(ASSET_MIX.gt3, {
    conservative: [40, 50, 10],
    moderate: [20, 40, 40],
    aggressive: [10, 30, 60],
  });
});

test("every mix adds up to 100 and growth never shrinks as the profile gets bolder", () => {
  for (const horizon of HORIZONS) {
    let growth = 0;
    for (const risk of RISK_PROFILES) {
      const mix = ASSET_MIX[horizon][risk];
      assert.equal(mix[0] + mix[1] + mix[2], 100);
      assert.ok(mix[2] >= growth);
      growth = mix[2];
    }
  }
});

test("money needed within a year stays low risk for every profile", () => {
  for (const risk of RISK_PROFILES) {
    const a = allocateAssetClasses(10_000_000, risk, "lt1");
    assert.deepEqual(
      a.items.map((i) => i.amount),
      [10_000_000, 0, 0],
    );
    assert.deepEqual(a.notes, ["assetNoteShort"]);
  }
});

test("a medium-risk part under Rp1 juta says it cannot order SBN ritel", () => {
  assert.deepEqual(allocateAssetClasses(1_999_000, "moderate", "y1_3").notes, [
    "assetNoteSbnMinimum",
  ]);
  assert.deepEqual(allocateAssetClasses(2_000_000, "moderate", "y1_3").notes, []);
});

test("nothing to simulate gives percentages, never zero Rupiah", () => {
  for (const amount of [null, 0, -5]) {
    const a = allocateAssetClasses(amount, "moderate", "gt3");
    assert.deepEqual(
      a.items.map((i) => [i.percent, i.amount]),
      [
        [20, null],
        [40, null],
        [40, null],
      ],
    );
  }
});

test("parts always add up exactly, including awkward and maximum amounts", () => {
  for (const amount of [0.01, 0.05, 1, 999, 1_000.01, 3_333_333, 999_999_999_999.99])
    for (const horizon of HORIZONS)
      for (const risk of RISK_PROFILES) {
        const a = allocateAssetClasses(amount, risk, horizon);
        const parts = a.items.map((i) => i.amount);
        assert.equal(sen(parts), Math.round(amount * 100), `${amount} ${risk} ${horizon}`);
        assert.equal(a.total, amount);
      }
  // Whole Rupiah in gives whole Rupiah out.
  assert.ok(
    allocateAssetClasses(3_333_333, "moderate", "y1_3").items.every((i) => i.amount! % 1 === 0),
  );
});

test("largest remainder gives the spare units to the closest parts", () => {
  assert.deepEqual(splitByPercent(1, [40, 50, 10]), [0, 1, 0]);
  assert.deepEqual(splitByPercent(3, [40, 50, 10]), [1, 2, 0]);
  // Spare units go to the largest remainders (.80, then .60), ties in order.
  assert.deepEqual(
    splitByPercent(99_999_999_999_999, [20, 40, 40]),
    [20_000_000_000_000, 40_000_000_000_000, 39_999_999_999_999],
  );
  assert.throws(() => splitByPercent(100, [50, 40]));
  assert.throws(() => splitByPercent(0.5, [100]));
});
