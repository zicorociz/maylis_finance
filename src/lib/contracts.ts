import { z } from "zod";
import { toMinor } from "./money";
export const moneyValue = z
  .union([
    z.number().finite(),
    z
      .string()
      .regex(/^-?\d+(?:\.\d{1,2})?$/)
      .transform(Number),
  ])
  .refine((n) => {
    try {
      toMinor(n);
      return true;
    } catch {
      return false;
    }
  }, "Invalid money response");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const accountSchema = z.object({
  account_id: z.string().uuid(),
  user_id: z.string().uuid(),
  name: z.string(),
  institution_name: z.string().nullable(),
  type: z.enum(["bank", "ewallet", "cash", "other"]),
  is_active: z.boolean(),
  initial_balance: moneyValue,
  interest_enabled: z.boolean(),
  interest_rate: z.number().finite().nullable(),
  admin_fee: moneyValue,
  notes: z.string().nullable(),
  created_at: z.string(),
  income_total: moneyValue,
  expense_total: moneyValue,
  interest_total: moneyValue,
  fee_total: moneyValue,
  transfer_in_total: moneyValue,
  transfer_out_total: moneyValue,
  transfer_fee_total: moneyValue,
  balance: moneyValue,
  opening_date: date,
  opening_date_assumed: z.boolean(),
  history_locked: z.boolean(),
  adjustment_total: moneyValue,
  tax_total: moneyValue.optional().default(0),
});
export const categorySchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid().nullable(),
  name: z.string(),
  type: z.enum(["income", "expense"]),
  is_default: z.boolean(),
  created_at: z.string(),
});
export const ledgerSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(["transaction", "transfer", "adjustment"]),
  date,
  createdAt: z.string(),
  description: z.string().nullable().default(null),
  amount: moneyValue,
  fee: moneyValue,
  flavor: z.enum([
    "income",
    "expense",
    "interest",
    "fee",
    "transfer",
    "withdrawal",
    "deposit",
    "adjustment",
  ]),
  transactionType: z.enum(["income", "expense", "interest", "fee"]).optional(),
  accountId: z.string().uuid().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  fromAccountId: z.string().uuid().optional(),
  toAccountId: z.string().uuid().optional(),
  tax: moneyValue.optional().default(0),
  feeKind: z.string().nullable().optional(),
  feeAccountId: z.string().uuid().nullable().optional(),
  scheduleId: z.string().uuid().nullable().optional(),
  /** Which pocket paid; only present on transactions. */
  pocket: z.enum(["bulanan", "tabungan", "darurat"]).optional(),
});
export const cursorSchema = z.object({
  date,
  createdAt: z.string(),
  id: z.string().uuid(),
  kind: z.string(),
});
export const ledgerPageSchema = z.object({
  entries: z.array(ledgerSchema),
  next_cursor: cursorSchema.nullable(),
});
export const dashboardSchema = z.object({
  from: date,
  to: date,
  as_of: date,
  total_money: moneyValue,
  starting_money: moneyValue,
  ending_money: moneyValue,
  income: moneyValue,
  interest: moneyValue,
  spending: moneyValue,
  fees: moneyValue,
  fee_breakdown: z.object({
    bank_fees: moneyValue,
    transaction_fees: moneyValue,
    transfer_fees: moneyValue,
  }),
  opening_additions: moneyValue,
  adjustments: moneyValue,
  operating_change: moneyValue,
  net_change: moneyValue,
  reconciliation_gap: moneyValue,
  transfers_total: moneyValue,
  cash_out: moneyValue,
  cash_in: moneyValue,
  spending_by_category: z.array(
    z.object({ category_id: z.string().uuid().nullable(), name: z.string(), total: moneyValue }),
  ),
  spending_by_day: z.array(z.object({ date, total: moneyValue })),
  interest_by_account: z.array(
    z.object({ account_id: z.string().uuid(), name: z.string(), total: moneyValue }),
  ),
  interest_tax: moneyValue.optional().default(0),
  // The server lists only the channels that were actually charged; absent channels are zero.
  fee_by_kind: z
    .object({
      bi_fast: moneyValue.optional().default(0),
      online: moneyValue.optional().default(0),
      skn: moneyValue.optional().default(0),
      rtgs: moneyValue.optional().default(0),
      topup: moneyValue.optional().default(0),
      atm: moneyValue.optional().default(0),
      qris: moneyValue.optional().default(0),
      other: moneyValue.optional().default(0),
    })
    .optional(),
});
export type AccountBalance = z.infer<typeof accountSchema>;
export type CategoryRow = z.infer<typeof categorySchema>;
export type LedgerEntry = z.infer<typeof ledgerSchema>;
export type LedgerCursor = z.infer<typeof cursorSchema>;
export function mapDashboard(data: unknown) {
  const r = dashboardSchema.parse(data);
  // Both server and client compare independently returned endpoints with flows.
  const clientGap =
    (toMinor(r.ending_money) - toMinor(r.starting_money) - toMinor(r.net_change)) / 100;
  if (toMinor(clientGap) !== toMinor(r.reconciliation_gap))
    throw new Error("Inconsistent reconciliation response");
  return {
    from: r.from,
    to: r.to,
    asOf: r.as_of,
    totalMoney: r.total_money,
    startingMoney: r.starting_money,
    endingMoney: r.ending_money,
    income: r.income,
    interest: r.interest,
    spending: r.spending,
    fees: r.fees,
    feeBreakdown: {
      bankFees: r.fee_breakdown.bank_fees,
      transactionFees: r.fee_breakdown.transaction_fees,
      transferFees: r.fee_breakdown.transfer_fees,
    },
    openingAdditions: r.opening_additions,
    adjustments: r.adjustments,
    operatingChange: r.operating_change,
    netChange: r.net_change,
    reconciliationGap: clientGap,
    transfersTotal: r.transfers_total,
    cashOut: r.cash_out,
    cashIn: r.cash_in,
    spendingByCategory: r.spending_by_category,
    spendingByDay: r.spending_by_day,
    interestByAccount: r.interest_by_account,
    interestTax: r.interest_tax ?? 0,
    feeByKind: r.fee_by_kind ?? {
      bi_fast: 0,
      online: 0,
      skn: 0,
      rtgs: 0,
      topup: 0,
      atm: 0,
      qris: 0,
      other: 0,
    },
  };
}

const uuid = z.string().uuid();
/** Latest reconciliation per account (account_reconciliation_status view). */
export const reconciliationStatusSchema = z
  .object({
    account_id: uuid,
    user_id: uuid,
    last_reconciled_date: date.nullable(),
    last_reconciled_at: z.string().nullable(),
    last_statement_balance: moneyValue.nullable(),
    last_delta: moneyValue.nullable(),
    reconciliation_count: z.number().int().nonnegative(),
    balance_drifted: z.boolean(),
  })
  .strict();
export const reconciliationRowSchema = z
  .object({
    id: uuid,
    user_id: uuid,
    account_id: uuid,
    reconciled_date: date,
    statement_balance: moneyValue,
    computed_balance: moneyValue,
    delta: moneyValue,
    adjustment_id: uuid.nullable(),
    note: z.string().nullable(),
    created_at: z.string(),
  })
  .strict();
export const reconcileResultSchema = z
  .object({
    id: uuid,
    accountId: uuid,
    date,
    statementBalance: moneyValue,
    computedBalance: moneyValue,
    delta: moneyValue,
    adjustmentId: uuid.nullable(),
  })
  .strict();
export type ReconciliationStatus = z.infer<typeof reconciliationStatusSchema>;
export type ReconciliationRow = z.infer<typeof reconciliationRowSchema>;
export type ReconcileResult = z.infer<typeof reconcileResultSchema>;

const shareBp = z.number().int().min(0).max(10000);
export const feeLeakSchema = z
  .object({
    from: date,
    to: date,
    as_of: date,
    account_id: uuid.nullable(),
    total: moneyValue,
    interest_tax: moneyValue,
    by_bank: z.array(
      z
        .object({
          bank: z.string(),
          total: moneyValue,
          share_bp: shareBp,
          by_kind: z.record(z.string(), moneyValue),
          account_ids: z.array(uuid),
        })
        .strict(),
    ),
    by_kind: z.array(z.object({ kind: z.string(), total: moneyValue, share_bp: shareBp }).strict()),
    projection: z
      .object({
        basis: z.string().regex(/^(average_[1-3]m|month_to_date)$/),
        months_used: z.number().int().min(0).max(3),
        monthly: moneyValue,
        annual: moneyValue,
      })
      .strict()
      .nullable(),
    locked: z.boolean(),
  })
  .strict();
export type FeeLeakBasis = "average_1m" | "average_2m" | "average_3m" | "month_to_date";
const sumMinor = (values: number[]) => values.reduce((sum, v) => sum + toMinor(v), 0);
export function mapFeeLeak(data: unknown) {
  const r = feeLeakSchema.parse(data);
  const total = toMinor(r.total);
  // The Free plan gets the current-month total only; the server says so with locked=true and
  // sends no breakdown or projection. A locked report that still carries detail is inconsistent.
  if (r.locked && (r.by_bank.length > 0 || r.by_kind.length > 0 || r.projection !== null))
    throw new Error("Inconsistent fee report response");
  if (!r.locked && r.projection === null) throw new Error("Inconsistent fee report response");
  // Both breakdowns must add up to the total the server reports; a mismatch is an error, never a guess.
  if (!r.locked && sumMinor(r.by_bank.map((b) => b.total)) !== total)
    throw new Error("Inconsistent fee report response");
  if (!r.locked && sumMinor(r.by_kind.map((k) => k.total)) !== total)
    throw new Error("Inconsistent fee report response");
  return {
    from: r.from,
    to: r.to,
    asOf: r.as_of,
    accountId: r.account_id,
    total: r.total,
    interestTax: r.interest_tax,
    byBank: r.by_bank.map((b) => ({
      bank: b.bank,
      total: b.total,
      shareBp: b.share_bp,
      byKind: b.by_kind,
      accountIds: b.account_ids,
    })),
    byKind: r.by_kind.map((k) => ({ kind: k.kind, total: k.total, shareBp: k.share_bp })),
    locked: r.locked,
    projection: r.projection
      ? {
          basis: r.projection.basis as FeeLeakBasis,
          monthsUsed: r.projection.months_used,
          monthly: r.projection.monthly,
          annual: r.projection.annual,
        }
      : null,
  };
}
export type FeeLeakReport = ReturnType<typeof mapFeeLeak>;

const nonNegativeMoney = moneyValue.refine((n) => n >= 0, "Invalid money response");
export const pocketSummarySchema = z
  .object({
    as_of: date,
    period_start: date,
    period_end: date,
    days_left: z.number().int().min(1).max(31),
    configured: z.boolean(),
    account_count: z.number().int().min(0),
    total_money: nonNegativeMoney,
    emergency: nonNegativeMoney,
    savings: nonNegativeMoney,
    spent_today: nonNegativeMoney,
    spent_period: nonNegativeMoney,
    first_entry_date: date.nullable(),
    months: z
      .array(
        z
          .object({
            month: date,
            outflow: nonNegativeMoney,
            expense_entries: z.number().int().min(0),
          })
          .strict(),
      )
      .length(3),
    profile: z
      .object({
        dependents_profile: z.enum(["single", "supporting", "family", "irregular"]).nullable(),
        manual_monthly_expense: nonNegativeMoney.nullable(),
        custom_multiplier: z
          .union([z.literal(3), z.literal(6), z.literal(9), z.literal(12)])
          .nullable(),
        manual_ef_target: nonNegativeMoney.nullable(),
        payday: z.number().int().min(1).max(31).nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export function mapPocketSummary(data: unknown) {
  const r = pocketSummarySchema.parse(data);
  // An impossible period would silently give a wrong daily figure, so it is an error.
  const days = Math.round((Date.parse(r.period_end) - Date.parse(r.as_of)) / 86_400_000) + 1;
  if (r.period_start > r.as_of || days !== r.days_left)
    throw new Error("Inconsistent pocket response");
  return {
    asOf: r.as_of,
    periodStart: r.period_start,
    periodEnd: r.period_end,
    daysLeft: r.days_left,
    configured: r.configured,
    accountCount: r.account_count,
    totalMoney: r.total_money,
    emergency: r.emergency,
    savings: r.savings,
    spentToday: r.spent_today,
    spentPeriod: r.spent_period,
    firstEntryDate: r.first_entry_date,
    months: r.months.map((m) => ({
      month: m.month,
      outflow: m.outflow,
      expenseEntries: m.expense_entries,
    })),
    profile: r.profile,
  };
}
export type PocketSummary = ReturnType<typeof mapPocketSummary>;
export type MoneyProfile = NonNullable<PocketSummary["profile"]>;
