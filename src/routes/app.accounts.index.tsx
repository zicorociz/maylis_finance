import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  Archive,
  ArchiveRestore,
  MoreVertical,
  Pencil,
  Plus,
  Scale,
  Trash2,
  Wallet,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { EmptyState } from "@/components/empty-state";
import { AccountDialog } from "@/components/account-dialog";
import { ReconcileBadge } from "@/components/reconcile-badge";
import { ReconcileDialog } from "@/components/reconcile-dialog";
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
  accountHasHistory,
  deleteAccount,
  friendlyError,
  getTotalMoney,
  setAccountActive,
  useAccounts,
  useReconciliationStatuses,
  useRefreshMoney,
  type AccountBalance,
  type AccountType,
  type ReconciliationStatus,
} from "@/lib/finance";
import { useLanguage } from "@/lib/i18n";
import { useLabels } from "@/lib/labels";

export const Route = createFileRoute("/app/accounts/")({
  component: AccountsPage,
});

function AccountsPage() {
  const { user } = useAuth();
  const refresh = useRefreshMoney();
  const { t } = useLanguage();
  const statuses = useReconciliationStatuses(user?.id);
  const statusOf = (id: string): ReconciliationStatus | undefined =>
    statuses.data?.find((s) => s.account_id === id);
  const [reconcileFor, setReconcileFor] = useState<AccountBalance | null>(null);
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
      if (refreshed) toast.success(nextActive ? t("acctsRestored") : t("acctsArchivedToast"));
      else toast.warning(t("acctsSavedStale"));
    } catch (error) {
      toast.error(friendlyError(error, t("acctsUpdateFail")));
    }
  }

  async function askDelete(account: AccountBalance) {
    try {
      const hasHistory = await accountHasHistory(account.account_id);
      if (hasHistory) {
        toast.error(t("acctsHasHistory"));
        return;
      }
      setPendingDelete(account);
    } catch {
      toast.error(t("acctsCheckFail"));
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setBusy(true);
    try {
      await deleteAccount(pendingDelete.account_id!);
      const refreshed = await refresh();
      if (refreshed) toast.success(t("acctsDeleted"));
      else toast.warning(t("acctsDeletedStale"));
      setPendingDelete(null);
    } catch (error) {
      toast.error(friendlyError(error, t("acctsDeleteFail")));
    } finally {
      setBusy(false);
    }
  }

  if (accountsQuery.isError)
    return (
      <>
        <PageHeader title={t("acctsTitle")} />
        <ErrorState retry={() => void accountsQuery.refetch()} />
      </>
    );
  if (accountsQuery.isPending)
    return (
      <>
        <PageHeader title={t("acctsTitle")} />
        <LoadingState />
      </>
    );

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <PageHeader title={t("acctsTitle")} description={t("acctsDesc")} />
        <Button
          className="h-11 gap-2"
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
        >
          <Plus className="size-4" /> {t("acctsAdd")}
        </Button>
      </div>

      <div className="card-surface mb-6 p-5">
        <p className="text-sm text-muted-foreground">{t("acctsTotal")}</p>
        <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">
          <Money value={total} />
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("acctsAcross", { n: String(accounts?.length ?? 0) })}
        </p>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">{t("acctsLoading")}</p>
      ) : active.length === 0 && archived.length === 0 ? (
        <EmptyState icon={Wallet} title={t("acctsEmptyTitle")} body={t("acctsEmptyBody")} />
      ) : (
        <div className="space-y-8">
          <div className="grid gap-3 sm:grid-cols-2">
            {active.map((account) => (
              <AccountCard
                key={account.account_id}
                account={account}
                status={statusOf(account.account_id)}
                onReconcile={() => setReconcileFor(account)}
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
                {t("acctsArchived")}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {archived.map((account) => (
                  <AccountCard
                    key={account.account_id}
                    account={account}
                    archived
                    status={statusOf(account.account_id)}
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
      {reconcileFor && (
        <ReconcileDialog
          open
          onOpenChange={(o) => !o && setReconcileFor(null)}
          account={reconcileFor}
        />
      )}

      <AlertDialog open={Boolean(pendingDelete)} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("acctsDeleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("acctsDeleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void confirmDelete();
              }}
            >
              {busy ? t("acctsDeleting") : t("acctsDelete")}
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
  status,
  onReconcile,
  onEdit,
  onArchive,
  onDelete,
}: {
  account: AccountBalance;
  archived?: boolean;
  status?: ReconciliationStatus | undefined;
  onReconcile?: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const { t } = useLanguage();
  const { typeLabel } = useLabels();
  return (
    <div className="card-surface account-card relative p-6">
      <div className="absolute right-3 top-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              className="size-11"
              aria-label={t("acctsActionsFor", { name: account.name })}
            >
              <MoreVertical className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onEdit}>
              <Pencil className="size-4" /> {t("acctsEdit")}
            </DropdownMenuItem>
            {!archived && onReconcile ? (
              <DropdownMenuItem onClick={onReconcile} data-testid="card-reconcile">
                <Scale className="size-4" /> {t("reconButton")}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onClick={onArchive}>
              {archived ? (
                <>
                  <ArchiveRestore className="size-4" /> {t("acctsRestore")}
                </>
              ) : (
                <>
                  <Archive className="size-4" /> {t("acctsArchive")}
                </>
              )}
            </DropdownMenuItem>
            <DropdownMenuItem className="text-destructive" onClick={onDelete}>
              <Trash2 className="size-4" /> {t("acctsDelete")}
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
          {typeLabel(account.type)}
          {archived ? t("acctsArchivedSuffix") : ""}
        </p>
        <p className="mt-3 text-2xl font-semibold tracking-tight tabular-nums">
          <Money value={account.balance} />
        </p>
        <ReconcileBadge status={status} className="mt-3" />
      </Link>
    </div>
  );
}
