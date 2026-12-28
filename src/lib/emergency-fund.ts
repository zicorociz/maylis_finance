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
