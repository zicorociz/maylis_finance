/** Database RPCs own financial writes; all owned accounts remain in wealth. */
import { useEffect } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables, Json } from "@/integrations/supabase/types";
import {
  accountSchema,
  categorySchema,
  ledgerPageSchema,
  mapFeeLeak,
  mapPocketSummary,
  moneyValue,
  reconcileResultSchema,
  reconciliationRowSchema,
  reconciliationStatusSchema,
  type LedgerCursor,
  type MoneyProfile,
  type ReconcileResult,
} from "./contracts";
import type { AccountBalance, CategoryRow, LedgerEntry } from "./contracts";
import { decimalAmount, todayISO, toMinor } from "./money";
import type { PocketSource } from "./pockets";
import { refreshMoneyQueries } from "./cache";
import { useAuth } from "./auth";
export type {
  AccountBalance,
  CategoryRow,
  FeeLeakReport,
  LedgerEntry,
  MoneyProfile,
  PocketSummary,
  ReconcileResult,
  ReconciliationRow,
  ReconciliationStatus,
} from "./contracts";
export type AccountRow = Tables<"accounts">;
export type TransactionRow = Tables<"transactions">;
export type TransferRow = Tables<"transfers">;
export type AccountType = "bank" | "ewallet" | "cash" | "other";
export type FeeKind = "bi_fast" | "online" | "skn" | "rtgs" | "topup" | "atm" | "qris" | "other";
export type TransactionType = "income" | "expense" | "interest" | "fee";

/** Canonical display order for account type pickers. Translated labels live in
 * src/lib/labels.ts (useLabels().typeLabel); do NOT re-introduce English constants here. */
export const ACCOUNT_TYPES: readonly AccountType[] = ["bank", "ewallet", "cash", "other"] as const;

export const INSTITUTIONS = [
  "BCA",
  "Mandiri",
  "BNI",
  "BRI",
  "Jago",
  "SeaBank",
  "DANA",
  "GoPay",
  "OVO",
  "ShopeePay",
  "Cash",
  "Other",
];

export function friendlyError(
  error: unknown,
  fallback = "We could not save this change. Please try again.",
): string {
  const message =
    typeof error === "object" && error && "message" in error ? String(error.message) : "";
  const marker = message.indexOf("MAYLIS:");
  return marker >= 0 ? message.slice(marker + 7).trim() : fallback;
}
export function accountsQueryOptions(userId: string | undefined) {
  return {
    queryKey: ["accounts", userId] as const,
    enabled: Boolean(userId),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const { data, error } = await supabase
        .from("account_balances")
        .select("*")
        .eq("user_id", userId!)
        .order("is_active", { ascending: false })
        .order("created_at")
        .abortSignal(signal);
      if (error) throw error;
      return accountSchema.array().parse(data);
    },
  };
}
export function useAccounts(userId: string | undefined) {
  return useQuery(accountsQueryOptions(userId));
}
export function useAccount(userId: string | undefined, id: string) {
  const q = useAccounts(userId);
  return { ...q, account: q.data?.find((a) => a.account_id === id) ?? null };
}
export function getTotalMoney(accounts: AccountBalance[] | undefined): number | undefined {
  return accounts ? accounts.reduce((sum, a) => sum + toMinor(a.balance), 0) / 100 : undefined;
}
export function getAccountBalance(
  accounts: AccountBalance[] | undefined,
  id: string,
): number | undefined {
  return accounts?.find((a) => a.account_id === id)?.balance;
}
export function categoriesQueryOptions(userId: string | undefined) {
  return {
    queryKey: ["categories", userId] as const,
    enabled: Boolean(userId),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const { data, error } = await supabase
        .from("categories")
        .select("*")
        .order("name")
        .abortSignal(signal);
      if (error) throw error;
      return categorySchema.array().parse(data);
    },
  };
}
export function useCategories() {
  const { user } = useAuth();
  return useQuery(categoriesQueryOptions(user?.id));
}
export type LedgerKindFilter =
  | "all"
  | "income"
  | "expense"
  | "interest"
  | "fee"
  | "transfer"
  | "withdrawal"
  | "deposit"
  | "adjustment";
export type LedgerFilters = {
  accountId?: string;
  from?: string;
  to?: string;
  type?: LedgerKindFilter;
  categoryId?: string;
  limit?: number;
  search?: string;
};
async function fetchLedger(
  filters: LedgerFilters,
  signal: AbortSignal,
  cursor: LedgerCursor | null = null,
) {
  const { data, error } = await supabase
    .rpc("ledger_page", {
      p_limit: filters.limit ?? 25,
      ...(cursor ? { p_cursor: cursor } : {}),
      ...(filters.accountId ? { p_account_id: filters.accountId } : {}),
      ...(filters.from ? { p_from: filters.from } : {}),
      ...(filters.to ? { p_to: filters.to } : {}),
      ...(filters.categoryId ? { p_category_id: filters.categoryId } : {}),
      p_type: filters.type ?? "all",
      p_search: filters.search ?? "",
    })
    .abortSignal(signal);
  if (error) throw error;
  return ledgerPageSchema.parse(data);
}
export function ledgerQueryOptions(userId: string | undefined, filters: LedgerFilters = {}) {
  return {
    queryKey: ["ledger", userId, filters] as const,
    enabled: Boolean(userId),
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      (await fetchLedger(filters, signal)).entries,
  };
}
export function useLedger(userId: string | undefined, filters: LedgerFilters = {}) {
  return useQuery(ledgerQueryOptions(userId, filters));
}
export function useLedgerPages(userId: string | undefined, filters: LedgerFilters = {}) {
  return useInfiniteQuery({
    queryKey: ["ledger-pages", userId, filters],
    enabled: Boolean(userId),
    initialPageParam: null as LedgerCursor | null,
    queryFn: ({ signal, pageParam }) => fetchLedger(filters, signal, pageParam),
    getNextPageParam: (page) => page.next_cursor,
  });
}
export function entryFlavor(
  entry: LedgerEntry,
  _accounts?: AccountBalance[],
): Exclude<LedgerKindFilter, "all"> {
  return entry.flavor;
}
/** Canonical display order for ledger-kind pickers. Translated labels live in
 * src/lib/labels.ts (useLabels().flavorLabel). */
export const LEDGER_FLAVORS: readonly Exclude<LedgerKindFilter, "all">[] = [
  "income",
  "expense",
  "interest",
  "fee",
  "transfer",
  "withdrawal",
  "deposit",
  "adjustment",
] as const;
export function entryEffectOnAccount(e: LedgerEntry, id: string): number {
  if (e.kind === "adjustment") return e.accountId === id ? e.amount : 0;
  if (e.kind === "transaction") {
    if (e.accountId !== id) return 0;
    const taxMinor = e.tax ? toMinor(e.tax) : 0;
    return (
      ((e.transactionType === "income" || e.transactionType === "interest" ? 1 : -1) *
        toMinor(e.amount) -
        toMinor(e.fee) -
        taxMinor) /
      100
    );
  }
  if (e.fromAccountId === id) {
    const feeFromSource = e.feeAccountId ? 0 : toMinor(e.fee);
    return -(toMinor(e.amount) + feeFromSource) / 100;
  }
  if (e.feeAccountId && e.feeAccountId === id) return -toMinor(e.fee) / 100;
  return e.toAccountId === id ? e.amount : 0;
}
export function getAccountSummary(a: AccountBalance) {
  return {
    initialBalance: a.initial_balance,
    income: a.income_total,
    expense: a.expense_total,
    fees: a.fee_total,
    interest: a.interest_total,
    transferIn: a.transfer_in_total,
    transferOut: a.transfer_out_total,
    transferFees: a.transfer_fee_total,
    balance: a.balance,
    adjustments: a.adjustment_total,
  };
}
export type AccountInput = {
  name: string;
  institution_name: string | null;
  type: AccountType;
  initial_balance: number;
  opening_date: string;
  interest_enabled: boolean;
  interest_rate: number | null;
  admin_fee: number;
  notes: string | null;
  is_active?: boolean;
};
function accountPayload(input: Partial<AccountInput>): Json {
  return {
    ...input,
    ...(input.initial_balance !== undefined
      ? { initial_balance: decimalAmount(input.initial_balance) }
      : {}),
    ...(input.admin_fee !== undefined ? { admin_fee: decimalAmount(input.admin_fee) } : {}),
  };
}
export async function createAccount(_userId: string, input: AccountInput, requestId: string) {
  const { data, error } = await supabase.rpc("manage_account", {
    p_action: "create",
    p_payload: accountPayload(input),
    p_request_id: requestId,
  });
  if (error) throw error;
  return data;
}
export async function updateAccount(id: string, input: Partial<AccountInput>) {
  const { error } = await supabase.rpc("manage_account", {
    p_action: "update",
    p_payload: accountPayload(input),
    p_id: id,
  });
  if (error) throw error;
}
export const setAccountActive = (id: string, active: boolean) =>
  updateAccount(id, { is_active: active });
export async function deleteAccount(id: string) {
  const { error } = await supabase.rpc("manage_account", { p_action: "delete", p_id: id });
  if (error) throw error;
}
export async function accountHasHistory(id: string) {
  const { data, error } = await supabase
    .from("accounts")
    .select("history_locked")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data.history_locked;
}
export type TransactionInput = {
  accountId: string;
  type: TransactionType;
  amount: number;
  fee: number;
  categoryId: string | null;
  date: string;
  description: string | null;
  tax?: number;
  /** Expenses only. Left out: new entries use monthly money and edits keep their pocket. */
  pocket?: PocketSource;
};
export type TransferInput = {
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  fee: number;
  date: string;
  description: string | null;
  feeKind?: FeeKind | null;
  feeAccountId?: string | null;
};
async function mutate(
  kind: string,
  action: string,
  input:
    | TransactionInput
    | TransferInput
    | { accountId: string; amount: number; date: string; description: string }
    | null,
  id?: string,
  requestId?: string,
) {
  const payload: Json = input
    ? {
        ...input,
        amount: decimalAmount(input.amount),
        fee: "fee" in input ? decimalAmount(input.fee) : "0.00",
        ...("tax" in input && input.tax != null && input.tax !== 0
          ? { tax: decimalAmount(input.tax) }
          : {}),
        ...("feeKind" in input && input.feeKind != null ? { feeKind: input.feeKind } : {}),
        ...("feeAccountId" in input && input.feeAccountId != null
          ? { feeAccountId: input.feeAccountId }
          : {}),
      }
    : {};
  const { data, error } = await supabase.rpc("mutate_entry", {
    p_kind: kind,
    p_action: action,
    p_payload: payload,
    ...(id ? { p_id: id } : {}),
    ...(requestId ? { p_request_id: requestId } : {}),
  });
  if (error) throw error;
  return data;
}
export const createTransaction = (p: TransactionInput, r: string) =>
  mutate("transaction", "create", p, undefined, r);
export const updateTransaction = (id: string, p: TransactionInput) =>
  mutate("transaction", "update", p, id);
export const deleteTransaction = (id: string) => mutate("transaction", "delete", null, id);
export const createTransfer = (p: TransferInput, r: string) =>
  mutate("transfer", "create", p, undefined, r);
export const updateTransfer = (id: string, p: TransferInput) => mutate("transfer", "update", p, id);
export const deleteTransfer = (id: string) => mutate("transfer", "delete", null, id);
export const createCorrection = (
  p: { accountId: string; amount: number; date: string; description: string },
  r: string,
) => mutate("adjustment", "create", p, undefined, r);
export function useRefreshMoney() {
  const q = useQueryClient();
  return () => refreshMoneyQueries(q);
}
export async function createCategory(
  _userId: string,
  name: string,
  type: "income" | "expense",
): Promise<CategoryRow> {
  const { data: id, error } = await supabase.rpc("manage_category", {
    p_action: "create",
    p_name: name.trim(),
    p_type: type,
  });
  if (error) throw error;
  const { data, error: readError } = await supabase
    .from("categories")
    .select("*")
    .eq("id", id)
    .single();
  if (readError) throw readError;
  return categorySchema.parse(data);
}
export async function deleteCategory(id: string) {
  const { error } = await supabase.rpc("manage_category", { p_action: "delete", p_id: id });
  if (error) throw error;
}
type EntryPrefs = {
  lastAccountId?: string;
  lastExpenseCategoryId?: string;
  lastIncomeCategoryId?: string;
};
export function readEntryPrefs(userId: string | undefined): EntryPrefs {
  if (!userId || typeof window === "undefined") return {};
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem("maylis.entry." + userId) ?? "{}");
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(
        ([k, v]) =>
          ["lastAccountId", "lastExpenseCategoryId", "lastIncomeCategoryId"].includes(k) &&
          typeof v === "string",
      ),
    );
  } catch {
    return {};
  }
}
export function writeEntryPrefs(userId: string | undefined, patch: EntryPrefs) {
  if (!userId || typeof window === "undefined") return;
  try {
    sessionStorage.setItem(
      "maylis.entry." + userId,
      JSON.stringify({ ...readEntryPrefs(userId), ...patch }),
    );
  } catch {
    /* no persistence required */
  }
}

export type FeeItem = {
  scheduleId: string;
  accountId: string;
  accountName: string;
  label: string;
  period: string;
  date: string;
  amount: string;
  transactionId: string | null;
};
export type FeeAttentionItem = FeeItem & { reason: string; message: string };

export async function postDueFees(): Promise<{
  posted: FeeItem[];
  waived: FeeItem[];
  needs_attention: FeeAttentionItem[];
}> {
  const { data, error } = await supabase.rpc("post_due_fees");
  if (error) throw error;
  return (
    (data as { posted: FeeItem[]; waived: FeeItem[]; needs_attention: FeeAttentionItem[] }) ?? {
      posted: [],
      waived: [],
      needs_attention: [],
    }
  );
}

export async function skipFeePosting(scheduleId: string, period: string): Promise<void> {
  const { error } = await supabase.rpc("skip_fee_posting", {
    p_schedule_id: scheduleId,
    p_period: period,
  });
  if (error) throw error;
}

export type FeeScheduleAction = "create" | "update" | "deactivate";

export async function manageFeeSchedule(
  action: FeeScheduleAction,
  payload: {
    accountId?: string;
    amount?: number;
    dayOfMonth?: number;
    waiveMinBalance?: number | null;
    label?: string;
    startThisMonth?: boolean;
  },
  id?: string,
  requestId?: string,
): Promise<string> {
  const p: Json = {
    ...payload,
    ...(payload.amount !== undefined ? { amount: decimalAmount(payload.amount) } : {}),
    ...(payload.waiveMinBalance != null
      ? { waiveMinBalance: decimalAmount(payload.waiveMinBalance) }
      : {}),
  };
  const { data, error } = await supabase.rpc("manage_fee_schedule", {
    p_action: action,
    p_payload: p,
    ...(id ? { p_id: id } : {}),
    ...(requestId ? { p_request_id: requestId } : {}),
  });
  if (error) throw error;
  return data as string;
}

export function useFeeSchedules(userId: string | undefined, accountId: string | undefined) {
  return useQuery({
    queryKey: ["fee-schedules", userId, accountId],
    enabled: Boolean(userId && accountId),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const { data, error } = await supabase
        .from("account_fee_schedules")
        .select("*")
        .eq("user_id", userId!)
        .eq("account_id", accountId!)
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .abortSignal(signal);
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** Reconciliation: the SERVER computes the gap; the browser only sends the figure it read. */
export async function reconcileAccount(
  input: {
    accountId: string;
    date: string;
    statementBalance: number;
    note: string | null;
    expectedComputed?: number | null;
  },
  requestId: string,
): Promise<ReconcileResult> {
  const { data, error } = await supabase.rpc("reconcile_account", {
    p_account_id: input.accountId,
    p_date: input.date,
    p_statement_balance: decimalAmount(input.statementBalance),
    // p_note has no SQL default, so it is always sent (empty means "no note"; the server nullifs it).
    p_note: input.note?.trim() ?? "",
    p_request_id: requestId,
    ...(input.expectedComputed != null
      ? { p_expected_computed: decimalAmount(input.expectedComputed) }
      : {}),
  });
  if (error) throw error;
  return reconcileResultSchema.parse(data);
}

export function useBalanceAsOf(
  userId: string | undefined,
  accountId: string | undefined,
  date: string,
  enabled = true,
) {
  return useQuery({
    queryKey: ["reconciliation", "preview", userId, accountId, date],
    enabled: Boolean(userId && accountId && date && enabled),
    gcTime: 0,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const { data, error } = await supabase
        .rpc("account_balance_as_of", { p_account_id: accountId!, p_date: date })
        .abortSignal(signal);
      if (error) throw error;
      return moneyValue.parse(data);
    },
  });
}

export function useReconciliationStatuses(userId: string | undefined) {
  return useQuery({
    queryKey: ["reconciliation", "status", userId],
    enabled: Boolean(userId),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const { data, error } = await supabase
        .from("account_reconciliation_status")
        .select("*")
        .eq("user_id", userId!)
        .abortSignal(signal);
      if (error) throw error;
      return reconciliationStatusSchema.array().parse(data);
    },
  });
}

export function useReconciliationHistory(
  userId: string | undefined,
  accountId: string | undefined,
  limit = 5,
) {
  return useQuery({
    queryKey: ["reconciliation", "history", userId, accountId, limit],
    enabled: Boolean(userId && accountId),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const { data, error } = await supabase
        .from("account_reconciliations")
        .select("*")
        .eq("user_id", userId!)
        .eq("account_id", accountId!)
        .order("reconciled_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(limit)
        .abortSignal(signal);
      if (error) throw error;
      return reconciliationRowSchema.array().parse(data);
    },
  });
}

export function useFeeLeak(
  userId: string | undefined,
  range: { from: string; through: string },
  accountId?: string,
) {
  return useQuery({
    queryKey: ["fee-leak", userId, accountId ?? null, range.from, range.through],
    enabled: Boolean(userId),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const { data, error } = await supabase
        .rpc("fee_leak_report", {
          p_from: range.from,
          p_through: range.through,
          ...(accountId ? { p_account_id: accountId } : {}),
        })
        .abortSignal(signal);
      if (error) throw error;
      return mapFeeLeak(data);
    },
  });
}

export function usePocketSummary(userId: string | undefined) {
  const query = useQuery({
    queryKey: ["pockets", userId] as const,
    enabled: Boolean(userId),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const { data, error } = await supabase.rpc("pocket_summary").abortSignal(signal);
      if (error) throw error;
      return mapPocketSummary(data);
    },
  });
  const { data, refetch } = query;
  const asOf = data?.asOf;
  // The daily figure depends on the Jakarta date, so an open screen reloads after midnight.
  useEffect(() => {
    if (!asOf) return;
    const timer = setInterval(() => {
      if (todayISO() !== asOf) void refetch();
    }, 60_000);
    return () => clearInterval(timer);
  }, [asOf, refetch]);
  return query;
}
/** Set both pockets to the wanted amounts. The amounts on screen go along, so the server can
 * reject a stale form. No bank money moves. */
export async function setPockets(
  next: { emergency: number; savings: number },
  shown: { emergency: number; savings: number },
  requestId: string,
) {
  const { error } = await supabase.rpc("set_pockets", {
    p_emergency: decimalAmount(next.emergency),
    p_savings: decimalAmount(next.savings),
    p_expected_emergency: decimalAmount(shown.emergency),
    p_expected_savings: decimalAmount(shown.savings),
    p_request_id: requestId,
  });
  if (error) throw error;
}
/** Only the keys given are changed; null clears one. PostgreSQL validates and enforces Pro. */
export async function saveMoneyProfile(patch: Partial<MoneyProfile>) {
  const { manual_monthly_expense: expense, manual_ef_target: target, ...rest } = patch;
  const { error } = await supabase.rpc("save_money_profile", {
    p_payload: {
      ...rest,
      ...(expense === undefined
        ? {}
        : { manual_monthly_expense: expense === null ? null : decimalAmount(expense) }),
      ...(target === undefined
        ? {}
        : { manual_ef_target: target === null ? null : decimalAmount(target) }),
    },
  });
  if (error) throw error;
}
