import { Money, usePrivacy } from "@/lib/privacy";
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
  FLAVOR_LABEL,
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
  const { hidden } = usePrivacy();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const accountName = (id?: string) =>
    accounts.find((a) => a.account_id === id)?.name ?? "Unknown account";
  const categoryName = (id?: string | null) => categories.find((c) => c.id === id)?.name ?? "—";

  async function confirmDelete() {
    if (!entry || deleting || entry.kind === "adjustment") return;
    setDeleting(true);
    try {
      if (entry.kind === "transfer") await deleteTransfer(entry.id);
      else await deleteTransaction(entry.id);
      const refreshed = await refresh();
      if (refreshed) toast.success("Entry deleted");
      else toast.warning("Deleted. Retry loading before relying on current totals.");
      setConfirming(false);
      onOpenChange(false);
    } catch (error) {
      toast.error(friendlyError(error, "Entry could not be deleted. Please try again."));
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
                <DialogTitle>{FLAVOR_LABEL[flavor]}</DialogTitle>
                <DialogDescription>
                  {isTransfer
                    ? `${accountName(entry.fromAccountId)} → ${accountName(entry.toAccountId)}`
                    : categoryName(entry.categoryId)}
                </DialogDescription>
              </DialogHeader>

              <dl className="space-y-2 text-sm">
                <Row label="Amount" value={<Money value={entry.amount} />} />
                {isTransfer ? (
                  <>
                    <Row label="From" value={accountName(entry.fromAccountId)} />
                    <Row label="To" value={accountName(entry.toAccountId)} />
                  </>
                ) : (
                  <Row label="Account" value={accountName(entry.accountId)} />
                )}
                <Row label="Fee" value={<Money value={entry.fee} />} />
                <Row label="Date" value={formatDateID(entry.date)} />
                <Row
                  label="Note"
                  value={hidden && entry.description ? "Note hidden" : entry.description || "—"}
                />
              </dl>

              {entry.kind === "adjustment" ? (
                <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">
                  A dated correction is permanent. To reverse it, add a new correction with the
                  opposite amount and a reason.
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
                    <Pencil className="size-4" /> Edit
                  </Button>
                  <Button
                    variant="destructive"
                    className="h-11 min-w-0 flex-1 gap-2 px-3"
                    onClick={() => setConfirming(true)}
                  >
                    <Trash2 className="size-4" /> Delete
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
            <AlertDialogTitle>Delete this transaction?</AlertDialogTitle>
            <AlertDialogDescription>
              Your account balance will be recalculated. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmDelete();
              }}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete"}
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
