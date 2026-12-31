import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Plus, Pencil, Scale } from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { LedgerList } from "@/components/ledger-list";
import { EntryDialog } from "@/components/entry-dialog";
import { AccountDialog } from "@/components/account-dialog";
import { CorrectionDialog } from "@/components/correction-dialog";
import { ReconcileBadge } from "@/components/reconcile-badge";
import { ReconcileDialog } from "@/components/reconcile-dialog";
import { ErrorState, LoadingState } from "@/components/query-state";
import { useAuth } from "@/lib/auth";
import {
  useAccount,
  useAccounts,
  useCategories,
  useLedgerPages,
  useReconciliationHistory,
  useReconciliationStatuses,
  type LedgerEntry,
} from "@/lib/finance";
import { useLanguage } from "@/lib/i18n";
import { useLabels } from "@/lib/labels";
import { Money } from "@/lib/privacy";
import { formatDateID, formatSignedIDR } from "@/lib/money";
export const Route = createFileRoute("/app/accounts/$accountId")({ component: AccountDetail });
function AccountDetail() {
  const { accountId } = Route.useParams();
  const { user } = useAuth();
  const { t } = useLanguage();
  const { typeLabel } = useLabels();
  const statuses = useReconciliationStatuses(user?.id);
  const history = useReconciliationHistory(user?.id, accountId);
  const account = useAccount(user?.id, accountId),
    accounts = useAccounts(user?.id),
    categories = useCategories(),
    ledger = useLedgerPages(user?.id, { accountId, limit: 25 });
  const [open, setOpen] = useState(false),
    [editAccount, setEditAccount] = useState(false),
    [correct, setCorrect] = useState(false),
    [reconcile, setReconcile] = useState(false),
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
        title={t("acctDetailNotFound")}
        message={t("acctDetailNotFoundBody")}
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
        {t("acctDetailAll")}
      </Link>
      <div className="page-heading">
        <PageHeader
          title={a.name}
          description={`${a.institution_name || typeLabel(a.type)}${a.is_active ? "" : t("acctsArchivedSuffix")}`}
        />
        <Button variant="outline" onClick={() => setEditAccount(true)}>
          <Pencil size={16} />
          {t("acctDetailEdit")}
        </Button>
      </div>
      <section className="card-surface mb-6 p-6 sm:p-8">
        <p className="eyebrow">{t("acctDetailBalance")}</p>
        <p className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          <Money value={a.balance} />
        </p>
        <div className="mt-3">
          <ReconcileBadge
            showAsOf
            status={statuses.data?.find((s) => s.account_id === accountId)}
          />
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {t("acctDetailOpening", {
            amount: "\u0000",
            date: formatDateID(a.opening_date),
          })
            .split("\u0000")
            .flatMap((part, i) =>
              i === 0 ? [part] : [<Money key="opening" value={a.initial_balance} />, part],
            )}
        </p>
        {a.opening_date_assumed && (
          <p className="mt-2 text-xs text-muted-foreground">{t("acctDetailAssumed")}</p>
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
            {t("navAddEntry")}
          </Button>
          <Button
            variant="outline"
            disabled={!a.is_active}
            data-testid="open-reconcile"
            onClick={() => setReconcile(true)}
          >
            <Scale size={16} />
            {t("reconButton")}
          </Button>
        </div>
        {!a.is_active && (
          <p className="mt-3 text-sm text-muted-foreground">{t("acctDetailRestoreFirst")}</p>
        )}
      </section>
      <div className="metric-grid mb-8">
        {[
          [t("acctDetailIncome"), a.income_total],
          [t("acctDetailSpending"), a.expense_total],
          [t("acctDetailTransferIn"), a.transfer_in_total],
          [t("acctDetailTransferOut"), a.transfer_out_total],
        ].map(([label, value]) => (
          <div key={String(label)} className="metric-card">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-3 text-lg font-semibold">
              <Money value={value} />
            </p>
          </div>
        ))}
      </div>
      <section className="card-surface mb-8 p-5" data-testid="reconcile-history">
        <h2 className="text-lg font-bold tracking-tight">{t("reconHistoryTitle")}</h2>
        {history.isError ? (
          <p role="alert" className="mt-3 text-sm text-danger">
            {t("reconHistoryError")}
          </p>
        ) : history.isPending ? (
          <div className="mt-3 h-10 skeleton rounded-lg" role="status" />
        ) : history.data.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">{t("reconHistoryEmpty")}</p>
        ) : (
          <ul className="mt-3 divide-y divide-border rounded-2xl border border-border bg-card">
            {history.data.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-3 py-2 text-sm"
              >
                <span className="font-semibold">{formatDateID(r.reconciled_date)}</span>
                <span className="font-bold tabular-nums">
                  {r.delta === 0
                    ? t("reconHistoryMatch")
                    : t("reconHistoryGap", { amount: formatSignedIDR(r.delta) })}
                </span>
                {r.note && (
                  <span className="w-full break-words text-xs text-muted-foreground">{r.note}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <h2 className="mb-4 text-lg font-bold tracking-tight">{t("acctDetailActivity")}</h2>
      {ledger.isError ? (
        <ErrorState title={t("acctDetailHistoryError")} retry={() => void ledger.refetch()} />
      ) : ledger.isPending ? (
        <LoadingState variant="list" />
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
              loading={ledger.isFetchingNextPage}
              disabled={ledger.isFetchingNextPage}
              onClick={() => void ledger.fetchNextPage()}
            >
              {t("txLoadMore")}
            </Button>
          )}
        </>
      )}
      <EntryDialog open={open} onOpenChange={setOpen} entry={entry} defaultAccountId={accountId} />
      <AccountDialog open={editAccount} onOpenChange={setEditAccount} account={a} />
      <ReconcileDialog
        open={reconcile}
        onOpenChange={setReconcile}
        account={a}
        onManualCorrection={() => {
          setReconcile(false);
          setCorrect(true);
        }}
      />
      <CorrectionDialog open={correct} onOpenChange={setCorrect} account={a} />
    </>
  );
}
