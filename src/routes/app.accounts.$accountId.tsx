import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Plus, Pencil, Scale } from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { LedgerList } from "@/components/ledger-list";
import { EntryDialog } from "@/components/entry-dialog";
import { AccountDialog } from "@/components/account-dialog";
import { CorrectionDialog } from "@/components/correction-dialog";
import { ErrorState, LoadingState } from "@/components/query-state";
import { useAuth } from "@/lib/auth";
import {
  useAccount,
  useAccounts,
  useCategories,
  useLedgerPages,
  type LedgerEntry,
} from "@/lib/finance";
import { Money } from "@/lib/privacy";
import { formatDateID } from "@/lib/money";
export const Route = createFileRoute("/app/accounts/$accountId")({ component: AccountDetail });
function AccountDetail() {
  const { accountId } = Route.useParams();
  const { user } = useAuth();
  const account = useAccount(user?.id, accountId),
    accounts = useAccounts(user?.id),
    categories = useCategories(),
    ledger = useLedgerPages(user?.id, { accountId, limit: 25 });
  const [open, setOpen] = useState(false),
    [editAccount, setEditAccount] = useState(false),
    [correct, setCorrect] = useState(false),
    [entry, setEntry] = useState<LedgerEntry | null>(null);
  if (account.isError || categories.isError)
    return (
      <ErrorState
        retry={() => {
          void account.refetch();
          void categories.refetch();
        }}
      />
    );
  if (account.isPending || categories.isPending) return <LoadingState />;
  const a = account.account;
  if (!a)
    return (
      <ErrorState
        title="Account not found"
        message="This account may have been removed. Return to Accounts to choose another."
        retry={() => void account.refetch()}
      />
    );
  return (
    <>
      <Link
        to="/app/accounts"
        className="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground"
      >
        <ArrowLeft size={16} />
        All accounts
      </Link>
      <div className="page-heading">
        <PageHeader
          title={a.name}
          description={`${a.institution_name || a.type}${a.is_active ? "" : " · Archived"}`}
        />
        <Button variant="outline" onClick={() => setEditAccount(true)}>
          <Pencil size={16} />
          Edit account
        </Button>
      </div>
      <section className="card-surface mb-6 p-6 sm:p-8">
        <p className="eyebrow">CURRENT BALANCE</p>
        <p className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          <Money value={a.balance} />
        </p>
        <p className="mt-3 text-xs text-muted-foreground">
          Opening balance <Money value={a.initial_balance} /> · {formatDateID(a.opening_date)} ·
          Included in total wealth
        </p>
        {a.opening_date_assumed && (
          <p className="mt-2 text-xs text-muted-foreground">
            Opening date was inferred from imported history. Review it during migration
            reconciliation.
          </p>
        )}
        <div className="mt-6 flex flex-wrap gap-2">
          <Button
            disabled={!a.is_active}
            onClick={() => {
              setEntry(null);
              setOpen(true);
            }}
          >
            <Plus size={16} />
            Add entry
          </Button>
          <Button variant="outline" disabled={!a.is_active} onClick={() => setCorrect(true)}>
            <Scale size={16} />
            Balance correction
          </Button>
        </div>
        {!a.is_active && (
          <p className="mt-3 text-sm text-muted-foreground">
            Restore this account from Accounts before adding or editing entries. Its history and
            wealth are preserved.
          </p>
        )}
      </section>
      <div className="metric-grid mb-8">
        {[
          ["Income", a.income_total],
          ["Spending", a.expense_total],
          ["Transfer in", a.transfer_in_total],
          ["Transfer out", a.transfer_out_total],
        ].map(([label, value]) => (
          <div key={String(label)} className="metric-card">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-3 text-lg font-semibold">
              <Money value={value} />
            </p>
          </div>
        ))}
      </div>
      <h2 className="mb-4 text-lg font-extrabold tracking-tight">Account activity</h2>
      {ledger.isError ? (
        <ErrorState title="History unavailable" retry={() => void ledger.refetch()} />
      ) : ledger.isPending ? (
        <LoadingState />
      ) : (
        <>
          <LedgerList
            entries={ledger.data.pages.flatMap((p) => p.entries)}
            accounts={accounts.data ?? []}
            categories={categories.data}
            perspectiveAccountId={accountId}
            onEdit={(e) => {
              setEntry(e);
              setOpen(true);
            }}
          />
          {ledger.hasNextPage && (
            <Button
              className="mx-auto mt-5 flex"
              variant="outline"
              disabled={ledger.isFetchingNextPage}
              onClick={() => void ledger.fetchNextPage()}
            >
              Load more activity
            </Button>
          )}
        </>
      )}
      <EntryDialog open={open} onOpenChange={setOpen} entry={entry} defaultAccountId={accountId} />
      <AccountDialog open={editAccount} onOpenChange={setEditAccount} account={a} />
      <CorrectionDialog open={correct} onOpenChange={setCorrect} account={a} />
    </>
  );
}
