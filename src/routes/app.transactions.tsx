import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Search, Plus, SlidersHorizontal } from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LedgerList } from "@/components/ledger-list";
import { EntryDialog } from "@/components/entry-dialog";
import { ErrorState, LoadingState, EmptyStateCard } from "@/components/query-state";
import { useAuth } from "@/lib/auth";
import {
  useAccounts,
  useCategories,
  useLedgerPages,
  type LedgerEntry,
  type LedgerKindFilter,
} from "@/lib/finance";
import { todayISO } from "@/lib/money";
import { useLabels } from "@/lib/labels";
import { useLanguage } from "@/lib/i18n";
export const Route = createFileRoute("/app/transactions")({
  component: History,
  head: () => ({ meta: [{ title: "Activity · Maylis Finance" }] }),
});
function History() {
  const { t } = useLanguage();
  const { flavorLabel, categoryLabel } = useLabels();
  const { user } = useAuth();
  const accounts = useAccounts(user?.id),
    categories = useCategories();
  const [search, setSearch] = useState(""),
    [debounced, setDebounced] = useState(""),
    [accountId, setAccountId] = useState(""),
    [type, setType] = useState<LedgerKindFilter>("all"),
    [categoryId, setCategoryId] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [filters, setFilters] = useState(false),
    [open, setOpen] = useState(false),
    [editing, setEditing] = useState<LedgerEntry | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const validRange = !from || !to || from <= to;
  const ledger = useLedgerPages(user?.id, {
    limit: 25,
    search: debounced,
    type,
    ...(accountId ? { accountId } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  });
  const entries = ledger.data?.pages.flatMap((p) => p.entries);
  return (
    <>
      <div className="page-heading">
        <PageHeader title={t("txTitle")} description={t("txDesc")} />
        <Button
          onClick={() => {
            setEditing(null);
            setOpen(true);
          }}
        >
          <Plus size={17} />
          {t("navAddEntry")}
        </Button>
      </div>
      <section className="card-surface mb-6 p-4 sm:p-5">
        <div className="flex gap-3">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3.5 top-3.5 size-4 text-muted-foreground" />
            <Input
              className="h-11 pl-10"
              aria-label={t("txSearchLabel")}
              placeholder={t("txSearchPlaceholder")}
              maxLength={120}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Button variant="outline" aria-expanded={filters} onClick={() => setFilters((v) => !v)}>
            <SlidersHorizontal size={16} />
            <span className="hidden sm:inline">{t("txFilters")}</span>
          </Button>
        </div>
        {filters && (
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Filter label={t("txAccount")} id="history-account">
              <select
                id="history-account"
                className="native-select"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                <option value="">{t("txAllAccounts")}</option>
                {accounts.data?.map((a) => (
                  <option key={a.account_id} value={a.account_id}>
                    {a.name}
                    {a.is_active ? "" : t("txArchivedSuffix")}
                  </option>
                ))}
              </select>
            </Filter>
            <Filter label={t("txEntryType")} id="history-type">
              <select
                id="history-type"
                className="native-select"
                value={type}
                onChange={(e) => {
                  setType(e.target.value as LedgerKindFilter);
                  setCategoryId("");
                }}
              >
                <option value="all">{t("txAllTypes")}</option>
                {(
                  [
                    "income",
                    "expense",
                    "interest",
                    "fee",
                    "transfer",
                    "withdrawal",
                    "deposit",
                    "adjustment",
                  ] as const
                ).map((v) => (
                  <option key={v} value={v}>
                    {flavorLabel(v)}
                  </option>
                ))}
              </select>
            </Filter>
            <Filter label={t("txCategory")} id="history-category">
              <select
                id="history-category"
                className="native-select"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                <option value="">{t("txAllCategories")}</option>
                {categories.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {categoryLabel(c.name)}
                  </option>
                ))}
              </select>
            </Filter>
            <Filter label={t("txFrom")} id="history-from">
              <Input
                id="history-from"
                type="date"
                value={from}
                max={todayISO()}
                onChange={(e) => setFrom(e.target.value)}
              />
            </Filter>
            <Filter label={t("txThrough")} id="history-to">
              <Input
                id="history-to"
                type="date"
                value={to}
                max={todayISO()}
                onChange={(e) => setTo(e.target.value)}
              />
            </Filter>
            <Button
              variant="ghost"
              className="self-end"
              onClick={() => {
                setSearch("");
                setAccountId("");
                setType("all");
                setCategoryId("");
                setFrom("");
                setTo("");
              }}
            >
              {t("txReset")}
            </Button>
          </div>
        )}
      </section>
      {!validRange ? (
        <p role="alert">{t("txRangeInvalid")}</p>
      ) : accounts.isError || categories.isError || ledger.isError ? (
        <ErrorState
          title={t("txLoadError")}
          retry={() => {
            void accounts.refetch();
            void categories.refetch();
            void ledger.refetch();
          }}
        />
      ) : accounts.isPending || categories.isPending || ledger.isPending ? (
        <LoadingState variant="list" />
      ) : (
        <>
          <p className="mb-3 text-xs text-muted-foreground">
            {ledger.isFetching
              ? t("txUpdating")
              : t("txLoaded", { n: String(entries?.length ?? 0) })}
          </p>
          <LedgerList
            entries={entries ?? []}
            accounts={accounts.data}
            categories={categories.data}
            onEdit={(e) => {
              setEditing(e);
              setOpen(true);
            }}
            emptyState={
              <EmptyStateCard
                title={search ? t("txNoMatch") : t("txFresh")}
                description={search ? t("txNoMatchBody") : t("txFreshBody")}
              />
            }
          />
          {ledger.hasNextPage && (
            <Button
              className="mx-auto mt-6 flex"
              variant="outline"
              loading={ledger.isFetchingNextPage}
              disabled={ledger.isFetchingNextPage}
              onClick={() => void ledger.fetchNextPage()}
            >
              {ledger.isFetchingNextPage ? t("txLoading") : t("txLoadMore")}
            </Button>
          )}
        </>
      )}
      <EntryDialog open={open} onOpenChange={setOpen} entry={editing} />
    </>
  );
}
function Filter({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
