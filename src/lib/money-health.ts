import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { mapMoneyHealth } from "./contracts";
import { decimalAmount, formatIDR } from "./money";
import type { TranslationKey, TranslationParams } from "./i18n";
import type { MessageParam, MoneyProfile, Purpose, ReadinessStatus } from "./readiness";

export function useMoneyHealth(userId: string | undefined) {
  return useQuery({
    queryKey: ["money-health", userId] as const,
    enabled: Boolean(userId),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const { data, error } = await supabase.rpc("money_health_snapshot").abortSignal(signal);
      if (error) throw error;
      return mapMoneyHealth(data);
    },
  });
}

/** Only the keys given are changed; null clears one. PostgreSQL validates and enforces Pro. */
export async function saveMoneyProfile(patch: Partial<MoneyProfile>) {
  const payload = Object.fromEntries(
    Object.entries(patch).map(([key, value]) => [
      key,
      value !== null && (key === "manual_monthly_expense" || key === "manual_ef_target")
        ? decimalAmount(value as number)
        : value,
    ]),
  );
  const { error } = await supabase.rpc("save_money_profile", { p_payload: payload });
  if (error) throw error;
}

/** A null purpose returns the account to automatic. */
export async function setAccountPurpose(accountId: string, purpose: Purpose | null) {
  const { error } = await supabase.rpc("set_account_purpose", {
    p_account_id: accountId,
    // The generated types cannot express a nullable argument.
    p_purpose: purpose as string,
  });
  if (error) throw error;
}

export const STATUS_KEY: Record<ReadinessStatus, TranslationKey> = {
  unknown: "readinessStatusUnknown",
  not_ready: "readinessStatusNotReady",
  start_small: "readinessStatusStartSmall",
  ready: "readinessStatusReady",
};

/** Translate an engine message, formatting or hiding its money values. */
export function messageText(
  t: (key: TranslationKey, params?: TranslationParams) => string,
  hidden: boolean,
  message: { key: TranslationKey; params: Record<string, MessageParam> },
): string {
  return t(
    message.key,
    Object.fromEntries(
      Object.entries(message.params).map(([name, param]) => [
        name,
        "money" in param ? (hidden ? "••••••" : formatIDR(param.money)) : param.count,
      ]),
    ),
  );
}
