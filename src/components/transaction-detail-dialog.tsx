import { Money, usePrivacy } from "@/lib/privacy";
import { useLanguage } from "@/lib/i18n";
import { POCKET_LABEL, useLabels } from "@/lib/labels";
import { useState } from "react";
import { toast } from "sonner";
import { Pencil, Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatDateID } from "@/lib/money";
import {
  deleteTransaction,
  deleteTransfer,
  entryFlavor,
  friendlyError,
  useRefreshMoney,
  type AccountBalance,
  type CategoryRow,
  type LedgerEntry,
} from "@/lib/finance";

type Props = {
  entry: LedgerEntry | null;
  accounts: AccountBalance[];
  categories: CategoryRow[];
  onOpenChange: (open: boolean) => void;
  onEdit: (entry: LedgerEntry) => void;
};

export function TransactionDetailDialog({
  entry,
  accounts,
  categories,
  onOpenChange,
  onEdit,
}: Props) {
  const refresh = useRefreshMoney();
  const { t } = useLanguage();
  const { flavorLabel, categoryLabel } = useLabels();
  const { hidden } = usePrivacy();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const accountName = (id?: string) =>
    accounts.find((a) => a.account_id === id)?.name ?? t("ledgerUnknownAccount");
  const categoryName = (id?: string | null) => {
    const name = categories.find((c) => c.id === id)?.name;
    return name ? categoryLabel(name) : "—";
  };

  async function confirmDelete() {
    if (!entry || deleting || entry.kind === "adjustment") return;
    setDeleting(true);
    try {
      if (entry.kind === "transfer") await deleteTransfer(entry.id);
      else await deleteTransaction(entry.id);
      const refreshed = await refresh();
      if (refreshed) toast.success(t("tdDeleted"));
      else toast.warning(t("tdDeletedStale"));
      setConfirming(false);
      onOpenChange(false);
    } catch (error) {
      toast.error(friendlyError(error, t("tdDeleteFail")));
    } finally {
      setDeleting(false);
    }
  }

  const flavor = entry ? entryFlavor(entry, accounts) : "expense";
  const isTransfer = entry?.kind === "transfer";

  return (
    <>
      <Dialog open={Boolean(entry)} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          {entry ? (
            <>
              <DialogHeader>
                <DialogTitle>{flavorLabel(flavor)}</DialogTitle>
                <DialogDescription>
                  {isTransfer
                    ? `${accountName(entry.fromAccountId)} → ${accountName(entry.toAccountId)}`
                    : categoryName(entry.categoryId)}
                </DialogDescription>
              </DialogHeader>

              <dl className="space-y-2 text-sm">
                <Row label={t("tdAmount")} value={<Money value={entry.amount} />} />
                {isTransfer ? (
                  <>
                    <Row label={t("tdFrom")} value={accountName(entry.fromAccountId)} />
                    <Row label={t("tdTo")} value={accountName(entry.toAccountId)} />
                  </>
                ) : (
                  <Row label={t("tdAccount")} value={accountName(entry.accountId)} />
                )}
                <Row label={t("tdFee")} value={<Money value={entry.fee} />} />
                {flavor === "expense" && (
                  <Row
                    label={t("sourceTitle")}
                    value={t(POCKET_LABEL[entry.pocket ?? "bulanan"])}
                  />
                )}
                <Row label={t("tdDate")} value={formatDateID(entry.date)} />
                <Row
                  label={t("tdNote")}
                  value={
                    hidden && entry.description ? t("ledgerNoteHidden") : entry.description || "—"
                  }
                />
              </dl>

              {entry.kind === "adjustment" ? (
                <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">
                  {t("tdAdjustNote")}
                </p>
              ) : (
                <div className="mt-2 flex gap-2">
                  <Button
                    variant="outline"
                    className="h-11 min-w-0 flex-1 gap-2 px-3"
                    onClick={() => {
                      onOpenChange(false);
                      onEdit(entry);
                    }}
                  >
                    <Pencil className="size-4" /> {t("tdEdit")}
                  </Button>
                  <Button
                    variant="destructive"
                    className="h-11 min-w-0 flex-1 gap-2 px-3"
                    onClick={() => setConfirming(true)}
                  >
                    <Trash2 className="size-4" /> {t("tdDelete")}
                  </Button>
                </div>
              )}
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("tdDeleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("tdDeleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmDelete();
              }}
              disabled={deleting}
            >
              {deleting ? t("tdDeleting") : t("tdDelete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border/60 pb-2 last:border-0">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right text-sm font-medium tabular-nums">{value}</dd>
    </div>
  );
}
