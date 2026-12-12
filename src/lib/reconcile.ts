/** Pure helpers for the "last reconciled" badge. Dates are Jakarta booking dates (YYYY-MM-DD). */
export const STALE_AFTER_DAYS = 30;
export type ReconcileState = "never" | "recent" | "stale";
export type ReconcileBadge = {
  state: ReconcileState;
  days: number | null;
  /** The ledger at the reconciled date no longer equals the figure the member entered. */
  drifted: boolean;
};
function dayNumber(iso: string): number {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(ms)) throw new Error("Invalid booking date");
  return Math.round(ms / 86_400_000);
}
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}
export function reconcileBadge(
  status: { last_reconciled_date: string | null; balance_drifted: boolean } | undefined,
  today: string,
): ReconcileBadge {
  if (!status?.last_reconciled_date) return { state: "never", days: null, drifted: false };
  const days = Math.max(0, daysBetween(status.last_reconciled_date, today));
  return {
    state: days > STALE_AFTER_DAYS ? "stale" : "recent",
    days,
    drifted: status.balance_drifted,
  };
}
