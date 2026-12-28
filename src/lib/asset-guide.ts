/** Educational asset class illustration: risk profile x time horizon x amount. Pure.
 *
 * It names asset classes only, never products, brands, tickers, coins or returns.
 * It is not investment advice; Maylis is not an OJK-licensed investment adviser.
 */
import { toMinor } from "./money";

export type RiskProfile = "conservative" | "moderate" | "aggressive";
export type Horizon = "lt1" | "y1_3" | "gt3";
export type AssetGroup = "low" | "mid" | "growth";
export type AssetNote = "assetNoteShort" | "assetNoteSbnMinimum";

/** Set to false to ship without the guide, for example while a legal review is pending. */
export const ASSET_GUIDE_ENABLED: boolean = true;
/** Smallest retail government securities (SBN ritel) order, in Rupiah. */
export const SBN_MIN_ORDER = 1_000_000;
export const RISK_PROFILES: readonly RiskProfile[] = ["conservative", "moderate", "aggressive"];
export const HORIZONS: readonly Horizon[] = ["lt1", "y1_3", "gt3"];
export const ASSET_GROUPS: readonly AssetGroup[] = ["low", "mid", "growth"];

/** Percentages in the order low, mid, growth. Money needed within a year stays low risk. */
export const ASSET_MIX: Record<Horizon, Record<RiskProfile, readonly [number, number, number]>> = {
  lt1: { conservative: [100, 0, 0], moderate: [100, 0, 0], aggressive: [100, 0, 0] },
  y1_3: { conservative: [60, 40, 0], moderate: [40, 50, 10], aggressive: [30, 50, 20] },
  gt3: { conservative: [40, 50, 10], moderate: [20, 40, 40], aggressive: [10, 30, 60] },
};

/** Split an integer by whole percentages using largest remainders, so the parts always add
 * up to the total. Never multiplies the total itself, which keeps large amounts exact. */
export function splitByPercent(total: number, percents: readonly number[]): number[] {
  if (!Number.isSafeInteger(total) || total < 0) throw new Error("Invalid amount to split");
  if (percents.reduce((sum, p) => sum + p, 0) !== 100 || percents.some((p) => p < 0))
    throw new Error("Percentages must add up to 100");
  const hundreds = Math.floor(total / 100);
  const units = total % 100;
  const parts = percents.map((p) => hundreds * p + Math.floor((units * p) / 100));
  let left = total - parts.reduce((sum, v) => sum + v, 0);
  const byRemainder = percents
    .map((p, index) => ({ index, remainder: (units * p) % 100 }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of byRemainder) {
    if (left === 0) break;
    parts[index]! += 1;
    left -= 1;
  }
  return parts;
}

export type AssetAllocation = {
  total: number;
  items: { group: AssetGroup; percent: number; amount: number | null }[];
  notes: AssetNote[];
};

/** A null amount (nothing to simulate) gives the percentages only, never zero Rupiah. */
export function allocateAssetClasses(
  amount: number | null,
  risk: RiskProfile,
  horizon: Horizon,
): AssetAllocation {
  const percents = ASSET_MIX[horizon][risk];
  const minor = amount === null || amount <= 0 ? null : toMinor(amount);
  // Whole Rupiah in, whole Rupiah out; sen are only split when the amount has them.
  const unit = minor !== null && minor % 100 === 0 ? 100 : 1;
  const parts =
    minor === null ? null : splitByPercent(minor / unit, percents).map((v) => (v * unit) / 100);
  const items = ASSET_GROUPS.map((group, index) => ({
    group,
    percent: percents[index]!,
    amount: parts ? parts[index]! : null,
  }));
  const notes: AssetNote[] = [];
  if (horizon === "lt1") notes.push("assetNoteShort");
  const mid = items[1]!.amount;
  if (mid !== null && mid > 0 && mid < SBN_MIN_ORDER) notes.push("assetNoteSbnMinimum");
  return { total: minor === null ? 0 : minor / 100, items, notes };
}
