import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Archive, ArchiveRestore, MoreVertical, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { EmptyState } from "@/components/empty-state";
import { AccountDialog } from "@/components/account-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { useAuth } from "@/lib/auth";
import { Money } from "@/lib/privacy";
import { ErrorState, LoadingState } from "@/components/query-state";
import {
  ACCOUNT_TYPE_LABEL,
  accountHasHistory,
  deleteAccount,
  friendlyError,
  getTotalMoney,
  setAccountActive,
  useAccounts,
  useRefreshMoney,
  type AccountBalance,
  type AccountType,
} from "@/lib/finance";

export const Route = createFileRoute("/app/accounts/")({
  component: AccountsPage,
});

function AccountsPage() {
  const { user } = useAuth();
  const refresh = useRefreshMoney();
  const accountsQuery = useAccounts(user?.id);
  const { data: accounts, isLoading } = accountsQuery;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<AccountBalance | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AccountBalance | null>(null);
  const [busy, setBusy] = useState(false);

  const active = useMemo(() => (accounts ?? []).filter((a) => a.is_active), [accounts]);
  const archived = useMemo(() => (accounts ?? []).filter((a) => !a.is_active), [accounts]);
  const total = getTotalMoney(accounts);

  async function toggleArchive(account: AccountBalance, nextActive: boolean) {
    try {
      await setAccountActive(account.account_id!, nextActive);
      const refreshed = await refresh();
      if (refreshed)
        toast.success(
          nextActive ? "Account restored" : "Account archived. Its balance stays in total wealth.",
        );
      else toast.warning("Saved. Please retry loading current figures.");
    } catch (error) {
      toast.error(friendlyError(error, "Account could not be updated."));
    }
  }

  async function askDelete(account: AccountBalance) {
    try {
      const hasHistory = await accountHasHistory(account.account_id);
      if (hasHistory) {
        toast.error("This account has financial history. Archive it to preserve that history.");
        return;
      }
      setPendingDelete(account);
    } catch {
      toast.error("Deletion eligibility could not be checked. Please retry.");
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setBusy(true);
    try {
      await deleteAccount(pendingDelete.account_id!);
      const refreshed = await refresh();
      if (refreshed) toast.success("Unused account deleted");
      else toast.warning("Deleted. Please retry loading current figures.");
      setPendingDelete(null);
    } catch (error) {
      toast.error(friendlyError(error, "Account could not be deleted."));
    } finally {
      setBusy(false);
    }
  }

  if (accountsQuery.isError)
    return (
      <>
        <PageHeader title="Your money, everywhere." />
        <ErrorState retry={() => void accountsQuery.refetch()} />
      </>
    );
  if (accountsQuery.isPending)
    return (
      <>
        <PageHeader title="Your money, everywhere." />
        <LoadingState />
      </>
    );

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          title="Your money, everywhere."
          description="Different places. One complete picture."
        />
        <Button
          className="h-11 gap-2"
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
        >
          <Plus className="size-4" /> Add Account
        </Button>
      </div>

      <div className="card-surface mb-6 p-5">
        <p className="text-sm text-muted-foreground">Total wealth</p>
        <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">
          <Money value={total} />
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Across {accounts?.length} accounts · archived balances are included
        </p>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading accounts…</p>
      ) : active.length === 0 && archived.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="No accounts yet"
          body="Add your first bank, e-wallet or cash account to start tracking."
        />
      ) : (
        <div className="space-y-8">
          <div className="grid gap-3 sm:grid-cols-2">
            {active.map((account) => (
              <AccountCard
                key={account.account_id}
                account={account}
                onEdit={() => {
                  setEditing(account);
                  setDialogOpen(true);
                }}
                onArchive={() => toggleArchive(account, false)}
                onDelete={() => askDelete(account)}
              />
            ))}
          </div>

          {archived.length > 0 ? (
            <div>
              <h2 className="mb-3 text-sm font-extrabold text-muted-foreground tracking-tight">
                Archived
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {archived.map((account) => (
                  <AccountCard
                    key={account.account_id}
                    account={account}
                    archived
                    onEdit={() => {
                      setEditing(account);
                      setDialogOpen(true);
                    }}
                    onArchive={() => toggleArchive(account, true)}
                    onDelete={() => askDelete(account)}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}

      <AccountDialog open={dialogOpen} onOpenChange={setDialogOpen} account={editing} />

      <AlertDialog open={Boolean(pendingDelete)} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this account?</AlertDialogTitle>
            <AlertDialogDescription>
              Only an account with no recorded history can be deleted. Its opening balance will be
              removed from tracked wealth. The database checks eligibility again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void confirmDelete();
              }}
            >
              {busy ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function AccountCard({
  account,
  archived,
  onEdit,
  onArchive,
  onDelete,
}: {
  account: AccountBalance;
  archived?: boolean;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="card-surface account-card relative p-6">
      <div className="absolute right-3 top-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              className="size-11"
              aria-label={`Actions for ${account.name}`}
            >
              <MoreVertical className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onEdit}>
              <Pencil className="size-4" /> Edit
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onArchive}>
              {archived ? (
                <>
                  <ArchiveRestore className="size-4" /> Restore
                </>
              ) : (
                <>
                  <Archive className="size-4" /> Archive
                </>
              )}
            </DropdownMenuItem>
            <DropdownMenuItem className="text-destructive" onClick={onDelete}>
              <Trash2 className="size-4" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Link
        to="/app/accounts/$accountId"
        params={{ accountId: account.account_id! }}
        className="block pr-8"
      >
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {account.institution_name ?? "—"}
        </p>
        <p className="mt-1 text-base font-semibold">{account.name}</p>
        <p className="text-xs text-muted-foreground">
          {ACCOUNT_TYPE_LABEL[(account.type as AccountType) ?? "other"]}
          {archived ? " · Archived" : ""}
        </p>
        <p className="mt-3 text-2xl font-semibold tracking-tight tabular-nums">
          <Money value={account.balance} />
        </p>
      </Link>
    </div>
  );
}
