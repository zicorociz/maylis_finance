/** Divide the real balances into pockets. Pure; every amount is integer minor units (sen).
 *
 * Order: investment accounts are already invested and savings accounts belong to goals.
 * The remaining pool covers this month first, then tops up the emergency accounts to the
 * target; what is left is investable. The pockets always add up to the balances given.
 */
import { roundUpThousand } from "./money";

export type PocketBalances = {
  /** Automatic and everyday-spending accounts: money without a dedicated job. */
  pool: number;
  emergency: number;
  goals: number;
  invested: number;
};

export type PocketDivision = {
  reserveNeeded: number | null;
  reserveFunded: number | null;
  /** Pool money counted toward the emergency fund. */
  emergencyFill: number | null;
  daily: number | null;
  emergency: number | null;
  goals: number;
  investable: number | null;
  invested: number;
  /** Money that cannot be divided yet because monthly spending is unknown. */
  undivided: number;
};

/** This month's needs: what is left of a usual month, never less than a quarter of it. */
export function monthReserve(monthlyExpense: number, spentThisMonth: number): number {
  return roundUpThousand(Math.max(monthlyExpense - spentThisMonth, Math.ceil(monthlyExpense / 4)));
}

export function dividePockets({
  balances,
  spentThisMonth,
  monthlyExpense,
  emergencyTarget,
}: {
  balances: PocketBalances;
  spentThisMonth: number;
  monthlyExpense: number | null;
  emergencyTarget: number | null;
}): PocketDivision {
  if (monthlyExpense === null || emergencyTarget === null)
    return {
      reserveNeeded: null,
      reserveFunded: null,
      emergencyFill: null,
      daily: null,
      emergency: null,
      goals: balances.goals,
      investable: null,
      invested: balances.invested,
      undivided: balances.pool + balances.emergency,
    };
  const reserveNeeded = monthReserve(monthlyExpense, spentThisMonth);
  const reserveFunded = Math.min(balances.pool, reserveNeeded);
  const rest = balances.pool - reserveFunded;
  const emergencyFill = Math.min(rest, Math.max(emergencyTarget - balances.emergency, 0));
  return {
    reserveNeeded,
    reserveFunded,
    emergencyFill,
    daily: reserveFunded,
    emergency: balances.emergency + emergencyFill,
    goals: balances.goals,
    investable: rest - emergencyFill,
    invested: balances.invested,
    undivided: 0,
  };
}
