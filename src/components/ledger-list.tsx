import { Money, usePrivacy } from "@/lib/privacy";
import { useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  Landmark,
  Percent,
  Receipt,
} from "lucide-react";
import { TransactionDetailDialog } from "@/components/transaction-detail-dialog";
import { cn } from "@/lib/utils";
import { formatIDR } from "@/lib/money";
import { useLabels } from "@/lib/labels";
import { useLanguage } from "@/lib/i18n";
import {
  entryEffectOnAccount,
  entryFlavor,
  type AccountBalance,
  type CategoryRow,
  type LedgerEntry,
} from "@/lib/finance";

const ICON = {
  income: ArrowDownLeft,
  expense: ArrowUpRight,
  interest: Percent,
  fee: Receipt,
  adjustment: Receipt,
  transfer: ArrowLeftRight,
  withdrawal: Banknote,
  deposit: Landmark,
} as const;

type Props = {
  entries: LedgerEntry[];
  accounts: AccountBalance[];
  categories: CategoryRow[];
  /** When set, amounts are shown from this account's point of view. */
  perspectiveAccountId?: string;
  onEdit: (entry: LedgerEntry) => void;
  emptyState?: React.ReactNode;
};

export function LedgerList({
  entries,
  accounts,
  categories,
  perspectiveAccountId,
  onEdit,
  emptyState,
}: Props) {
  const { hidden } = usePrivacy();
  const { t } = useLanguage();
  const { flavorLabel, categoryLabel, dayLabel } = useLabels();
  const [selected, setSelected] = useState<LedgerEntry | null>(null);

  const accountName = (id?: string) =>
    accounts.find((a) => a.account_id === id)?.name ?? t("ledgerUnknownAccount");
  const categoryName = (id?: string | null) => {
    const name = categories.find((c) => c.id === id)?.name;
    return name ? categoryLabel(name) : null;
  };
  const feeText = (fee: number) =>
    hidden ? t("ledgerFeeHidden") : t("ledgerFee", { amount: formatIDR(fee) });

  if (entries.length === 0) {
    return (
      <>
        {emptyState ?? (
          <div className="card-surface p-8 text-center">
            <p className="text-sm text-muted-foreground">{t("ledgerNoRecords")}</p>
          </div>
        )}
      </>
    );
  }

  let lastDay = "";

  return (
    <>
      <ul className="space-y-2">
        {entries.map((entry) => {
          const flavor = entryFlavor(entry, accounts);
          const isMovement =
            flavor === "transfer" || flavor === "withdrawal" || flavor === "deposit";
          const Icon = ICON[flavor];

          const effect = perspectiveAccountId
            ? entryEffectOnAccount(entry, perspectiveAccountId)
            : isMovement
              ? -entry.fee
              : entryEffectOnAccount(entry, entry.accountId!);
          const positive = effect > 0;

          const title = isMovement
            ? `${accountName(entry.fromAccountId)} → ${accountName(entry.toAccountId)}`
            : (categoryName(entry.categoryId) ?? flavorLabel(flavor));

          const subtitle = isMovement
            ? [
                flavorLabel(flavor),
                hidden && entry.description ? t("ledgerNoteHidden") : entry.description,
                entry.fee > 0 ? feeText(entry.fee) : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : [
                hidden && entry.description ? t("ledgerNoteHidden") : entry.description,
                accountName(entry.accountId),
                entry.fee > 0 ? feeText(entry.fee) : null,
              ]
                .filter(Boolean)
                .join(" · ");

          const day = dayLabel(entry.date);
          const showDay = day !== lastDay;
          lastDay = day;

          return (
            <li key={`${entry.kind}-${entry.id}`}>
              {showDay ? (
                <p className="mb-1.5 mt-4 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground first:mt-0">
                  {day}
                </p>
              ) : null}
              <button
                type="button"
                onClick={() => setSelected(entry)}
                className={cn(
                  "ledger-row card-surface flex w-full items-center gap-3 p-4 text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isMovement && "bg-muted/30",
                )}
              >
                <span
                  className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-full",
                    isMovement
                      ? "bg-muted text-muted-foreground"
                      : positive
                        ? "bg-success/10 text-success"
                        : "bg-muted text-foreground",
                  )}
                  aria-hidden="true"
                >
                  <Icon className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span
                    className={cn(
                      "block text-sm font-semibold tabular-nums",
                      positive ? "text-success" : "text-foreground",
                    )}
                  >
                    {isMovement && !perspectiveAccountId ? (
                      <Money value={entry.amount} />
                    ) : (
                      <Money signed value={effect} />
                    )}
                  </span>
                  {isMovement ? (
                    <span className="block text-[0.68rem] text-muted-foreground">
                      {entry.fee > 0 ? feeText(entry.fee) : t("ledgerInternal")}
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <TransactionDetailDialog
        entry={selected}
        accounts={accounts}
        categories={categories}
        onOpenChange={(open) => !open && setSelected(null)}
        onEdit={onEdit}
      />
    </>
  );
}
