/** Emergency fund target and adequacy. Pure; every amount is integer minor units (sen). */
import { roundUpThousand, toMinor } from "./money";

export type DependentsProfile = "single" | "supporting" | "family" | "irregular";
export type Multiplier = 3 | 6 | 9 | 12;

export type EmergencySettings = {
  dependents_profile: DependentsProfile | null;
  custom_multiplier: Multiplier | null;
  /** Rupiah, as stored in the profile. */
  manual_ef_target: number | null;
};

export const MIN_EXPENSE_ENTRIES = 5;

/** Usual monthly spending in minor units: the average of complete months with enough entries,
 * else the member's estimate, else unknown. Never a made-up zero. */
export function usualMonthlyExpense(input: {
  firstEntryDate: string | null;
  months: { month: string; outflow: number; expenseEntries: number }[];
  estimate: number | null;
}): { amount: number | null; source: "ledger" | "estimate" | null; months: number } {
  const { firstEntryDate, estimate } = input;
  const valid = input.months.filter(
    (m) =>
      firstEntryDate !== null &&
      firstEntryDate <= m.month &&
      m.expenseEntries >= MIN_EXPENSE_ENTRIES &&
      m.outflow > 0,
  );
  if (valid.length)
    return {
      amount: Math.ceil(valid.reduce((sum, m) => sum + toMinor(m.outflow), 0) / valid.length),
      source: "ledger",
      months: valid.length,
    };
  if (estimate) return { amount: toMinor(estimate), source: "estimate", months: 0 };
  return { amount: null, source: null, months: 0 };
}

export type EmergencyLevel = "unknown" | "below_half" | "partial" | "full";

const BY_PROFILE: Record<DependentsProfile, Multiplier> = {
  single: 3,
  supporting: 6,
  family: 9,
  irregular: 12,
};

/** Months of spending to hold: the Pro choice, else from dependants, else six. */
export function multiplierFor(settings: EmergencySettings | null): Multiplier {
  if (settings?.custom_multiplier) return settings.custom_multiplier;
  return settings?.dependents_profile ? BY_PROFILE[settings.dependents_profile] : 6;
}

export function emergencyTarget(
  monthlyExpense: number | null,
  settings: EmergencySettings | null,
): number | null {
  if (settings?.manual_ef_target) return toMinor(settings.manual_ef_target);
  return monthlyExpense === null ? null : roundUpThousand(monthlyExpense * multiplierFor(settings));
}

export function emergencyAdequacy(
  current: number | null,
  target: number | null,
): { ratioBp: number | null; shortfall: number | null; level: EmergencyLevel } {
  if (current === null || target === null || target <= 0)
    return { ratioBp: null, shortfall: null, level: "unknown" };
  // Hundredths of a percent, floored, so 99.99% never reads as 100%. BigInt because
  // current x 10.000 can leave the safe integer range.
  const ratioBp = Number((BigInt(current) * 10_000n) / BigInt(target));
  return {
    ratioBp,
    shortfall: Math.max(target - current, 0),
    level: ratioBp < 5_000 ? "below_half" : ratioBp < 10_000 ? "partial" : "full",
  };
}
