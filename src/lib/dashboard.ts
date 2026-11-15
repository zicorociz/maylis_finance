import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { mapDashboard } from "./contracts";
import { todayISO } from "./money";
export { usePrivacy } from "./privacy";
export type PeriodKey = "this-month" | "last-month" | "last-30" | "this-year" | "custom";
export const PERIOD_LABEL: Record<PeriodKey, string> = {
  "this-month": "This month",
  "last-month": "Last month",
  "last-30": "Last 30 days",
  "this-year": "This year",
  custom: "Custom range",
};
export type Period = { key: PeriodKey; from: string; to: string };
export function periodRange(key: Exclude<PeriodKey, "custom">, now = new Date()): Period {
  const today = todayISO(now);
  const d = new Date(today + "T00:00:00Z");
  const y = d.getUTCFullYear(),
    m = d.getUTCMonth();
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  if (key === "this-month") return { key, from: iso(new Date(Date.UTC(y, m, 1))), to: today };
  if (key === "last-month")
    return {
      key,
      from: iso(new Date(Date.UTC(y, m - 1, 1))),
      to: iso(new Date(Date.UTC(y, m, 0))),
    };
  if (key === "this-year") return { key, from: `${y}-01-01`, to: today };
  d.setUTCDate(d.getUTCDate() - 29);
  return { key, from: iso(d), to: today };
}
export type DashboardSummary = ReturnType<typeof mapDashboard>;
export type CategorySpend = DashboardSummary["spendingByCategory"][number];
export type DaySpend = DashboardSummary["spendingByDay"][number];
export type AccountInterest = DashboardSummary["interestByAccount"][number];
export function dashboardQueryOptions(userId: string | undefined, p: Period) {
  return {
    queryKey: ["dashboard", userId, p.from, p.to] as const,
    enabled:
      Boolean(userId) && Boolean(p.from) && Boolean(p.to) && p.from <= p.to && p.to <= todayISO(),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const { data, error } = await supabase
        .rpc("dashboard_summary", { p_from: p.from, p_to: p.to })
        .abortSignal(signal);
      if (error) throw error;
      return mapDashboard(data);
    },
  };
}
export function useDashboard(userId: string | undefined, p: Period) {
  return useQuery(dashboardQueryOptions(userId, p));
}
export const maskAmount = (s: string, hidden: boolean) => (hidden ? "••••••" : s);
export type AccountSort = "balance-desc" | "balance-asc" | "name" | "type";
export const ACCOUNT_SORT_LABEL: Record<AccountSort, string> = {
  "balance-desc": "Highest balance",
  "balance-asc": "Lowest balance",
  name: "Account name",
  type: "Account type",
};
