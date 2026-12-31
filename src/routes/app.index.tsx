import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChartNoAxesColumn, ChevronRight, Plus } from "lucide-react";
import { AccountDialog } from "@/components/account-dialog";
import { EntryDialog, type EntryPreset } from "@/components/entry-dialog";
import { HomeHero } from "@/components/home-hero";
import { InfoBanner } from "@/components/info-banner";
import { LedgerList } from "@/components/ledger-list";
import { PocketSummaryCard } from "@/components/pocket-summary-card";
import { EmptyStateCard, ErrorState, LoadingState } from "@/components/query-state";
import { QuickActions } from "@/components/quick-actions";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { periodRange, useDashboard } from "@/lib/dashboard";
import { currentMonthRange } from "@/lib/fee-leak";
import {
  useAccounts,
  useCategories,
  useFeeLeak,
  useLedger,
  usePocketSummary,
  type LedgerEntry,
} from "@/lib/finance";
import { useLanguage } from "@/lib/i18n";
import { formatIDR } from "@/lib/money";
import { usePrivacy } from "@/lib/privacy";
import { isPro, useProfile } from "@/lib/profile";

export const Route = createFileRoute("/app/")({
  component: Home,
  head: () => ({ meta: [{ title: "Home · Maylis Finance" }] }),
});

function Home() {
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  const { hidden } = usePrivacy();
  const profile = useProfile(user?.id);
  const accounts = useAccounts(user?.id),
    categories = useCategories(),
    ledger = useLedger(user?.id, { limit: 5 }),
    pockets = usePocketSummary(user?.id);
  const month = useMemo(() => periodRange("this-month"), []);
  const feeRange = useMemo(() => currentMonthRange(), []);
  const totals = useDashboard(user?.id, month);
  const fees = useFeeLeak(user?.id, feeRange);
  const [entryOpen, setEntryOpen] = useState(false),
    [accountOpen, setAccountOpen] = useState(false),
    [editing, setEditing] = useState<LedgerEntry | null>(null),
    [preset, setPreset] = useState<EntryPreset>();
  const name = profile.data?.full_name?.split(" ")[0] || (lang === "id" ? "Kawan" : "there");

  function add(mode: EntryPreset["mode"]) {
    setEditing(null);
    setPreset({ mode });
    setEntryOpen(true);
  }

  return (
    <div className="mx-auto w-full max-w-2xl">
      <HomeHero
        name={name}
        total={totals.data?.totalMoney}
        status={totals.data ? "ready" : totals.isError ? "error" : "loading"}
        onIncome={() => add("income")}
        onExpense={() => add("expense")}
      />
      <div className="mt-5 space-y-6">
        {accounts.isPending || pockets.isPending ? (
          <HomeSkeleton />
        ) : accounts.data?.length === 0 ? (
          <EmptyStateCard
            title={t("emptyAccountsTitle")}
            description={t("emptyAccountsDesc")}
            action={
              <Button onClick={() => setAccountOpen(true)}>
                <Plus aria-hidden="true" />
                {t("addAnAccount")}
              </Button>
            }
          />
        ) : (
          <>
            {pockets.data && (
              <InfoBanner
                summary={pockets.data}
                free={profile.data !== undefined && !isPro(profile.data)}
              />
            )}
            <QuickActions onPick={add} />
            {pockets.isError ? (
              <div role="alert" className="card-surface p-5 text-sm">
                <p>{t("planError")}</p>
                <Button variant="outline" className="mt-3" onClick={() => void pockets.refetch()}>
                  {t("tryAgain")}
                </Button>
              </div>
            ) : (
              pockets.data?.configured && <PocketSummaryCard summary={pockets.data} />
            )}
            <section aria-labelledby="home-recent">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 id="home-recent" className="text-base font-semibold">
                  {t("homeRecent")}
                </h2>
                <Link
                  to="/app/transactions"
                  className="-my-2 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand"
                >
                  {t("homeSeeAll")}
                  <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </div>
              {ledger.isError || categories.isError || accounts.isError ? (
                <ErrorState
                  title={t("activityUnavailable")}
                  retry={() => {
                    void accounts.refetch();
                    void ledger.refetch();
                    void categories.refetch();
                  }}
                />
              ) : ledger.isPending || categories.isPending || accounts.isPending ? (
                <LoadingState variant="list" />
              ) : (
                <LedgerList
                  entries={ledger.data}
                  accounts={accounts.data}
                  categories={categories.data}
                  onEdit={(entry) => {
                    setPreset(undefined);
                    setEditing(entry);
                    setEntryOpen(true);
                  }}
                  emptyState={
                    <EmptyStateCard
                      title={t("startMoneyStory")}
                      description={t("startMoneyStoryDesc")}
                    />
                  }
                />
              )}
            </section>
          </>
        )}
        <Link
          to="/app/report"
          data-testid="hub-open-dashboard"
          className="card-surface flex min-h-16 items-center gap-3 p-4"
        >
          <span className="icon-tile bg-tint text-brand">
            <ChartNoAxesColumn size={20} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{t("hubOpenDashboard")}</span>
            <span className="block text-xs text-muted-foreground">
              {fees.data && fees.data.total > 0
                ? t("hubFeeTeaser", { amount: hidden ? "••••••" : formatIDR(fees.data.total) })
                : t("homeReportHint")}
            </span>
          </span>
          <ChevronRight size={18} className="shrink-0" aria-hidden="true" />
        </Link>
      </div>
      <EntryDialog
        open={entryOpen}
        onOpenChange={setEntryOpen}
        entry={editing}
        preset={editing ? undefined : preset}
      />
      <AccountDialog open={accountOpen} onOpenChange={setAccountOpen} />
    </div>
  );
}

/** Same heights as the real sections, so nothing jumps when they arrive. */
function HomeSkeleton() {
  return (
    <div className="space-y-6">
      <div>
        <div className="skeleton mb-3 h-5 w-28 rounded-full" />
        <div className="grid grid-cols-4 gap-2.5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton h-[84px] rounded-2xl" />
          ))}
        </div>
      </div>
      <div>
        <div className="skeleton mb-3 h-5 w-32 rounded-full" />
        <div className="skeleton h-48 rounded-3xl" />
      </div>
      <LoadingState variant="list" />
    </div>
  );
}
