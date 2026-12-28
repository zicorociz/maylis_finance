/** Virtual pockets over the combined balance. Pure: Rupiah in, Rupiah out, with all arithmetic
 * on integer minor units (sen).
 *
 * Emergency money and savings are set aside first; what remains is safe for the month, split
 * over the days left. PostgreSQL owns the balances. Nothing here records or moves money.
 */
import { toMinor } from "./money";

export type PocketSource = "bulanan" | "tabungan" | "darurat";

export type PocketInput = {
  totalMoney: number;
  emergency: number;
  savings: number;
  /** Days left in the period, today included. */
  daysLeft: number;
};

export type Pockets = {
  total: number;
  emergency: number;
  savings: number;
  /** Safe to spend this period; never negative. */
  monthly: number;
  /** Safe per day, rounded down to whole Rupiah. */
  daily: number;
  /** How far the amounts set aside exceed the total money. */
  shortage: number;
};

export function derivePockets({ totalMoney, emergency, savings, daysLeft }: PocketInput): Pockets {
  if (!Number.isInteger(daysLeft) || daysLeft < 1) throw new Error("Invalid number of days");
  const left = toMinor(totalMoney) - toMinor(emergency) - toMinor(savings);
  const monthly = Math.max(left, 0);
  // Subtracting the remainder first keeps the division exact for the largest balances.
  const daily = (monthly - (monthly % (daysLeft * 100))) / (daysLeft * 100);
  return {
    total: totalMoney,
    emergency,
    savings,
    monthly: monthly / 100,
    daily,
    shortage: Math.max(-left, 0) / 100,
  };
}

/** How much a new split exceeds the total money; 0 when the server would accept it.
 * Lowering the amounts set aside is always allowed, even while still short. */
export function allocationExcess(
  current: Pick<PocketInput, "totalMoney" | "emergency" | "savings">,
  next: { emergency: number; savings: number },
): number {
  const wanted = toMinor(next.emergency) + toMinor(next.savings);
  const before = toMinor(current.emergency) + toMinor(current.savings);
  const over = wanted - toMinor(current.totalMoney);
  return over > 0 && wanted > before ? over / 100 : 0;
}

export type PurchaseResult =
  /** `over_budget`: it can be recorded, but monthly money no longer covers what is set aside. */
  | { status: "ok" | "over_budget"; before: Pockets; after: Pockets }
  /** The chosen pocket, or all money together, is `missing` this much. Nothing to record. */
  | { status: "pocket_short" | "money_short"; before: Pockets; after: null; missing: number };

/** What buying something would do, paid from one pocket. Saves nothing. */
export function simulatePurchase(
  input: PocketInput,
  purchase: { amount: number; fee?: number; source: PocketSource },
): PurchaseResult {
  const cost = toMinor(purchase.amount) + toMinor(purchase.fee ?? 0);
  if (toMinor(purchase.amount) <= 0 || cost < toMinor(purchase.amount))
    throw new Error("Invalid purchase amount");
  const before = derivePockets(input);
  const total = toMinor(input.totalMoney);
  const short = (status: "pocket_short" | "money_short", missing: number): PurchaseResult => ({
    status,
    before,
    after: null,
    missing: missing / 100,
  });
  const take = (value: number, from: boolean) => (toMinor(value) - (from ? cost : 0)) / 100;
  if (purchase.source !== "bulanan") {
    const pocket = toMinor(purchase.source === "tabungan" ? input.savings : input.emergency);
    if (cost > pocket) return short("pocket_short", cost - pocket);
  }
  if (cost > total) return short("money_short", cost - total);
  const after = derivePockets({
    ...input,
    totalMoney: (total - cost) / 100,
    savings: take(input.savings, purchase.source === "tabungan"),
    emergency: take(input.emergency, purchase.source === "darurat"),
  });
  return { status: after.shortage > 0 ? "over_budget" : "ok", before, after };
}

/** The figures as if an already recorded expense had not happened, for previewing an edit. */
export function withoutExpense(
  input: PocketInput,
  expense: { amount: number; fee: number; source: PocketSource },
): PocketInput {
  const cost = toMinor(expense.amount) + toMinor(expense.fee);
  const give = (value: number, to: boolean) => (toMinor(value) + (to ? cost : 0)) / 100;
  return {
    totalMoney: give(input.totalMoney, true),
    savings: give(input.savings, expense.source === "tabungan"),
    emergency: give(input.emergency, expense.source === "darurat"),
    daysLeft: input.daysLeft,
  };
}

/** Accounts that could really pay: a pocket spans banks, but one account pays the bill. */
export function accountsCovering<T extends { balance: number; is_active: boolean }>(
  accounts: readonly T[],
  cost: number,
): T[] {
  return accounts.filter((a) => a.is_active && toMinor(a.balance) >= toMinor(cost));
}

export type Period = { start: string; end: string; daysLeft: number };

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The spending period holding a Jakarta date (`todayISO()`). Without a payday it is the
 * calendar month. Paydays past a short month's end fall on its last day. Mirrors
 * private.pocket_period, which decides the real figures. */
export function spendingPeriod(today: string, payday: number | null): Period {
  const now = Date.parse(`${today}T00:00:00Z`);
  const dom = payday ?? 1;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || Number.isNaN(now) || iso(now) !== today)
    throw new Error("Invalid date");
  if (!Number.isInteger(dom) || dom < 1 || dom > 31) throw new Error("Invalid payday");
  const year = Number(today.slice(0, 4)),
    month = Number(today.slice(5, 7)) - 1;
  const payIn = (offset: number) => {
    const lastDay = new Date(Date.UTC(year, month + offset + 1, 0)).getUTCDate();
    return Date.UTC(year, month + offset, Math.min(dom, lastDay));
  };
  const started = payIn(0) <= now;
  const start = payIn(started ? 0 : -1),
    next = payIn(started ? 1 : 0);
  return { start: iso(start), end: iso(next - DAY), daysLeft: (next - now) / DAY };
}
