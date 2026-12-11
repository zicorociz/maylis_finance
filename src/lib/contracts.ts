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
  fee_by_kind: z
    .object({
      bi_fast: moneyValue,
      online: moneyValue,
      skn: moneyValue,
      rtgs: moneyValue,
      topup: moneyValue,
      atm: moneyValue,
      qris: moneyValue,
      other: moneyValue,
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
