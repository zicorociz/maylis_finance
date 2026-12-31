import { Money, usePrivacy } from "@/lib/privacy";
import { useEffect, useRef, useState } from "react";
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
import { useLanguage } from "@/lib/i18n";
import { POCKET_LABEL, useLabels } from "@/lib/labels";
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

/** The entry just recorded, so it can be pointed out. Loading or filtering a list adds none. */
function useAddedEntry(entries: LedgerEntry[]): string | null {
  const known = useRef<Set<string> | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  useEffect(() => {
    const fresh = known.current && entries.filter((e) => !known.current!.has(e.id));
    if (fresh?.length === 1 && known.current!.size > 0) setAdded(fresh[0]!.id);
    known.current = new Set(entries.map((e) => e.id));
  }, [entries]);
  return added;
}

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
  const added = useAddedEntry(entries);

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

  const days: { day: string; entries: LedgerEntry[] }[] = [];
  for (const entry of entries) {
    const day = dayLabel(entry.date);
    if (days.at(-1)?.day === day) days.at(-1)!.entries.push(entry);
    else days.push({ day, entries: [entry] });
  }

  return (
    <>
      <div className="space-y-5">
        {days.map(({ day, entries: dayEntries }) => (
          <section key={dayEntries[0]!.id}>
            <h3 className="mb-2 px-1 text-xs font-semibold text-muted-foreground">{day}</h3>
            <ul className="card-surface divide-y divide-border overflow-hidden">
              {dayEntries.map((entry) => {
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

                const label = isMovement
                  ? entry.fee > 0
                    ? feeText(entry.fee)
                    : t("ledgerInternal")
                  : flavor === "expense"
                    ? t(POCKET_LABEL[entry.pocket ?? "bulanan"])
                    : flavorLabel(flavor);

                return (
                  <li
                    key={`${entry.kind}-${entry.id}`}
                    className={entry.id === added ? "row-added" : undefined}
                  >
                    <button
                      type="button"
                      onClick={() => setSelected(entry)}
                      className="ledger-row flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <span
                        className={cn(
                          "flex size-10 shrink-0 items-center justify-center rounded-xl",
                          isMovement ? "bg-muted text-muted-foreground" : "bg-tint text-brand",
                        )}
                        aria-hidden="true"
                      >
                        <Icon className="size-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{title}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {subtitle}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span
                          className={cn(
                            "block text-sm font-semibold tabular-nums",
                            isMovement && !perspectiveAccountId
                              ? "text-foreground"
                              : positive
                                ? "text-success"
                                : effect < 0 && "text-danger",
                          )}
                        >
                          {isMovement && !perspectiveAccountId ? (
                            <Money value={entry.amount} />
                          ) : (
                            <Money signed value={effect} />
                          )}
                        </span>
                        <span className="block text-xs text-muted-foreground">{label}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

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
