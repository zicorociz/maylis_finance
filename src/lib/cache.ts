import type { QueryClient } from "@tanstack/react-query";
export const MONEY_QUERY_ROOTS = [
  "accounts",
  "ledger",
  "ledger-pages",
  "dashboard",
  "reconciliation",
  "fee-leak",
  "money-health",
] as const;
export async function refreshMoneyQueries(client: QueryClient): Promise<boolean> {
  const results = await Promise.allSettled(
    MONEY_QUERY_ROOTS.map((root) =>
      client.invalidateQueries({ queryKey: [root] }, { throwOnError: true }),
    ),
  );
  return results.every((result) => result.status === "fulfilled");
}
export function clearPrivateState(client: QueryClient) {
  // clear() cancels active Query work and drops every cached identity, including categories.
  client.clear();
  if (typeof window !== "undefined") {
    try {
      Object.keys(sessionStorage)
        .filter((key) => key.startsWith("maylis.entry."))
        .forEach((key) => sessionStorage.removeItem(key));
      localStorage.removeItem("maylis.entry-prefs");
    } catch {
      /* storage can be disabled */
    }
  }
}
