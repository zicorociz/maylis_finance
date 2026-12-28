import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  ArrowRight,
  ArrowLeftRight,
  Plus,
  Landmark,
  Wallet,
  CheckCircle2,
  AlertTriangle,
  EyeOff,
} from "lucide-react";
import { BarChart, Bar, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LedgerList } from "@/components/ledger-list";
import { EntryDialog } from "@/components/entry-dialog";
import { QuickHub } from "@/components/quick-hub";
import { FeeLeakCard } from "@/components/fee-leak-card";
import { ReadinessCard } from "@/components/readiness-card";
import { AccountDialog } from "@/components/account-dialog";
import { LoadingState, ErrorState, EmptyStateCard } from "@/components/query-state";
import { useAuth } from "@/lib/auth";
import { useProfile } from "@/lib/profile";
import { useAccounts, useCategories, useFeeLeak, useLedger, type LedgerEntry } from "@/lib/finance";
import { currentMonthRange } from "@/lib/fee-leak";
import {
  useDashboard,
  periodRange,
  PERIOD_LABEL,
  type Period,
  type PeriodKey,
} from "@/lib/dashboard";
import { Money, usePrivacy } from "@/lib/privacy";
import { formatIDR, formatDateID, todayISO, addAmounts } from "@/lib/money";
import { useLanguage, LanguageToggle, type TranslationKey } from "@/lib/i18n";
import { useLabels } from "@/lib/labels";

export const Route = createFileRoute("/app/")({
  component: Overview,
  head: () => ({ meta: [{ title: "Overview · Maylis Finance" }] }),
});

function Overview() {
  const { t, lang } = useLanguage();
  const { categoryLabel } = useLabels();
  const { user } = useAuth();
  const profile = useProfile(user?.id);
  const accounts = useAccounts(user?.id),
    categories = useCategories(),
    ledger = useLedger(user?.id, { limit: 5 });
  const [period, setPeriod] = useState<Period>(() => periodRange("this-month"));
  const summary = useDashboard(user?.id, period);
  const monthRange = useMemo(() => currentMonthRange(), []);
  const feeTeaser = useFeeLeak(user?.id, monthRange);
  const { hidden } = usePrivacy();
  const [entryOpen, setEntryOpen] = useState(false),
    [accountOpen, setAccountOpen] = useState(false),
    [editing, setEditing] = useState<LedgerEntry | null>(null);
  const [viewMode, setViewMode] = useState<"hub" | "dashboard">("hub");
  const validRange =
    period.from && period.to && period.from <= period.to && period.to <= todayISO();
  const chart = useMemo(() => {
    if (!summary.data) return [];
    const byDay = new Map(summary.data.spendingByDay.map((d) => [d.date, d.total]));
    const from = new Date(summary.data.from + "T00:00:00Z"),
      end = new Date(summary.data.to + "T00:00:00Z");
    const list = [];
    for (const d = new Date(from); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
      const date = d.toISOString().slice(0, 10);
      list.push({ date, label: String(d.getUTCDate()), total: byDay.get(date) ?? 0 });
    }
    return list;
  }, [summary.data]);

  function add() {
    setEditing(null);
    setEntryOpen(true);
  }

  const firstName = profile.data?.full_name?.split(" ")[0] || (lang === "id" ? "Kawan" : "there");

  if (viewMode === "hub")
    return (
      <>
        <QuickHub
          firstName={firstName}
          totalMoney={summary.data?.totalMoney}
          status={summary.data ? "ready" : summary.isError ? "error" : "loading"}
          onAddEntry={add}
          onOpenDashboard={() => setViewMode("dashboard")}
          feeTeaser={
            feeTeaser.data
              ? { total: feeTeaser.data.total, annual: feeTeaser.data.projection?.annual }
              : undefined
          }
        >
          <ReadinessCard />
        </QuickHub>
        <EntryDialog open={entryOpen} onOpenChange={setEntryOpen} entry={editing} />
        <AccountDialog open={accountOpen} onOpenChange={setAccountOpen} />
      </>
    );

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" className="px-3" onClick={() => setViewMode("hub")}>
            <ArrowLeft size={16} />
            {t("backToHub")}
          </Button>
          <Button className="px-4" onClick={add}>
            <Plus size={16} />
            {t("fillData")}
          </Button>
        </div>
        <LanguageToggle />
      </div>
      <div className="page-heading">
        <PageHeader title={`${t("greetingTitle")} ${firstName}.`} description={t("greetingDesc")} />
        <Button onClick={add}>
          <Plus size={17} />
          {t("addEntry")}
        </Button>
      </div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="eyebrow">{t("moneyOverview")}</p>
        <select
          className="native-select !w-auto"
          aria-label={t("dashboardPeriod")}
          value={period.key}
          onChange={(e) => {
            const key = e.target.value as PeriodKey;
            setPeriod(key === "custom" ? { ...period, key } : periodRange(key));
          }}
        >
          {Object.entries(PERIOD_LABEL).map(([key, defaultLabel]) => (
            <option key={key} value={key}>
              {t(key as TranslationKey) !== key ? t(key as TranslationKey) : defaultLabel}
            </option>
          ))}
        </select>
      </div>
      {period.key === "custom" && (
        <div className="mb-5 grid max-w-lg grid-cols-2 gap-3">
          <label className="space-y-1 text-xs">
            {t("from")}
            <Input
              type="date"
              aria-label="Period start"
              max={todayISO()}
              value={period.from}
              onChange={(e) => setPeriod((p) => ({ ...p, from: e.target.value }))}
            />
          </label>
          <label className="space-y-1 text-xs">
            {t("through")}
            <Input
              type="date"
              aria-label="Period end"
              max={todayISO()}
              value={period.to}
              onChange={(e) => setPeriod((p) => ({ ...p, to: e.target.value }))}
            />
          </label>
        </div>
      )}
      {!validRange ? (
        <ErrorState
          title={t("checkDateRange")}
          message={t("checkDateRangeMsg")}
          retry={() => setPeriod(periodRange("this-month"))}
        />
      ) : accounts.isError || summary.isError ? (
        <ErrorState
          retry={() => {
            void accounts.refetch();
            void summary.refetch();
          }}
        />
      ) : accounts.isPending || summary.isPending ? (
        <LoadingState />
      ) : !accounts.data.length ? (
        <EmptyStateCard
          title={t("emptyAccountsTitle")}
          description={t("emptyAccountsDesc")}
          action={
            <Button onClick={() => setAccountOpen(true)}>
              <Plus size={16} />
              {t("addAnAccount")}
            </Button>
          }
        />
      ) : (
        <>
          {(summary.isFetching || accounts.isFetching) && (
            <p role="status" className="mb-3 text-xs text-muted-foreground">
              {t("updatingFigures")}
            </p>
          )}
          <section className="overview-hero">
            <div className="wealth-card">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-white">{t("totalWealth")}</span>
                <span className="rounded-full border-2 border-white px-3 py-1 text-[10px] font-semibold tracking-widest">
                  IDR
                </span>
              </div>
              <p data-testid="total-wealth" className="wealth-number">
                <Money value={summary.data.totalMoney} />
              </p>
              <p className="text-xs font-medium leading-relaxed text-white">
                {t("acrossAccounts").replace("{count}", String(accounts.data.length))}
                <br />
                {t("asOf")} {formatDateID(summary.data.asOf)} · {t("jakarta")}
              </p>
              <div className="wealth-footer">
                <span className="flex items-center gap-2 text-xs font-semibold text-white">
                  <span className="size-2 rounded-full border border-black bg-[#FFC83D]" />
                  {t("oneView")}
                </span>
                <Wallet size={23} className="text-white" />
              </div>
            </div>
            <div className="period-card">
              <p className="eyebrow">{t("thisPeriod")}</p>
              <p className="mt-4 text-sm text-muted-foreground">{t("moneyChangedBy")}</p>
              <p className="mt-2 text-3xl font-semibold tracking-tight">
                <Money signed value={summary.data.netChange} />
              </p>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                {formatDateID(summary.data.from)} — {formatDateID(summary.data.to)}
              </p>
              <div className="mt-5 border-t border-border pt-4 text-xs">
                <p className="flex justify-between gap-2">
                  <span className="text-muted-foreground">{t("fromIncomeCosts")}</span>
                  <Money signed value={summary.data.operatingChange} />
                </p>
                {summary.data.openingAdditions !== 0 && (
                  <p className="mt-2 flex justify-between gap-2">
                    <span className="text-muted-foreground">{t("openingBalancesAdded")}</span>
                    <Money value={summary.data.openingAdditions} />
                  </p>
                )}
                {summary.data.adjustments !== 0 && (
                  <p className="mt-2 flex justify-between gap-2">
                    <span className="text-muted-foreground">{t("balanceCorrections")}</span>
                    <Money signed value={summary.data.adjustments} />
                  </p>
                )}
              </div>
            </div>
          </section>
          <section className="metric-grid">
            <Metric
              label={t("income")}
              amount={summary.data.income}
              hint={t("incomeHint")}
              positive
            />
            <Metric label={t("spending")} amount={summary.data.spending} hint={t("spendingHint")} />
            <Metric
              label={t("interest")}
              amount={summary.data.interest}
              hint={t("interestHint")}
              positive
            />
            <Metric label={t("fees")} amount={summary.data.fees} hint={t("feesHint")} />
          </section>
          <ReadinessCard className="mb-6" />
          <FeeLeakCard />
          <div className="dashboard-columns">
            <section className="card-surface p-5 sm:p-6">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">{t("everydayPicture")}</p>
                  <h2 className="mt-1 text-lg font-extrabold tracking-tight">
                    {t("spendingRhythm")}
                  </h2>
                </div>
                <span className="rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
                  {t("byDay")}
                </span>
              </div>
              {hidden ? (
                <ChartHidden />
              ) : summary.data.spendingByDay.length === 0 ? (
                <div className="chart-empty">{t("noSpendingPeriod")}</div>
              ) : (
                <div
                  className="mt-6 h-52 min-w-0"
                  role="img"
                  aria-label={`Daily spending. Total ${formatIDR(summary.data.spending)} excluding fees.`}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chart} margin={{ top: 8, right: 0, left: -23, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="#D5CFC2" strokeDasharray="6 6" />
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        minTickGap={22}
                        tick={{ fontSize: 11, fill: "#222222" }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 10, fill: "#222222" }}
                        tickFormatter={(v) =>
                          v >= 1e6 ? `${v / 1e6}m` : v >= 1e3 ? `${v / 1e3}k` : String(v)
                        }
                      />
                      <Tooltip
                        labelFormatter={(_, payload) =>
                          formatDateID(String(payload[0]?.payload?.date ?? ""))
                        }
                        formatter={(v) => [formatIDR(Number(v)), t("spending")]}
                        contentStyle={{
                          borderRadius: 12,
                          border: "2px solid #111111",
                          boxShadow: "3px 3px 0px 0px #000000",
                          fontSize: 12,
                        }}
                      />
                      <Bar
                        isAnimationActive={false}
                        dataKey="total"
                        fill="#2B70FA"
                        stroke="#111111"
                        strokeWidth={1.5}
                        radius={[4, 4, 0, 0]}
                        maxBarSize={22}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              <p className="mt-3 text-xs text-muted-foreground">{t("purchasesOnlyNote")}</p>
            </section>
            <section className="card-surface p-5 sm:p-6">
              <p className="eyebrow">{t("whereItWent")}</p>
              <h2 className="mt-1 text-lg font-extrabold tracking-tight">{t("spendingMix")}</h2>
              {hidden ? (
                <ChartHidden />
              ) : summary.data.spendingByCategory.length === 0 ? (
                <div className="chart-empty">{t("categoriesAppearNote")}</div>
              ) : (
                <div className="mt-6 space-y-5">
                  {summary.data.spendingByCategory.slice(0, 5).map((c, i) => (
                    <div key={c.category_id ?? "none"}>
                      <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                        <span className="truncate font-medium">{categoryLabel(c.name)}</span>
                        <Money value={c.total} />
                      </div>
                      <div className="h-3 overflow-hidden rounded-full border-2 border-black bg-white">
                        <div
                          className={`h-full rounded-full mix-${i}`}
                          style={{
                            width: `${Math.max(2, (c.total / summary.data.spending) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
          <section className="mt-8">
            <div className="section-heading">
              <h2 className="text-lg font-extrabold tracking-tight">{t("yourAccounts")}</h2>
              <Link to="/app/accounts" className="text-sm font-bold text-[#111111] hover:underline">
                {t("manageAccounts")} <ArrowRight size={14} className="inline" />
              </Link>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {accounts.data
                .filter((a) => a.is_active)
                .slice(0, 3)
                .map((a, i) => (
                  <Link
                    key={a.account_id}
                    to="/app/accounts/$accountId"
                    params={{ accountId: a.account_id }}
                    className={`account-mini tone-${i}`}
                  >
                    <span className="flex items-center gap-3">
                      <span className="icon-tile !size-10 bg-white/70">
                        <Landmark size={18} />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">{a.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {a.institution_name || a.type}
                        </span>
                      </span>
                    </span>
                    <p className="mt-5 text-xl font-semibold tracking-tight">
                      <Money value={a.balance} />
                    </p>
                  </Link>
                ))}
              <button className="add-account-tile" onClick={() => setAccountOpen(true)}>
                <Plus size={22} />
                <span>{t("addAnAccount")}</span>
              </button>
            </div>
          </section>
          <div className="dashboard-columns mt-8">
            <section>
              <div className="section-heading mb-4">
                <h2 className="text-lg font-extrabold tracking-tight">{t("recentActivity")}</h2>
                <Link
                  to="/app/transactions"
                  className="text-sm font-bold text-[#111111] hover:underline"
                >
                  {t("viewAll")} <ArrowRight size={14} className="inline" />
                </Link>
              </div>
              {ledger.isError || categories.isError ? (
                <ErrorState
                  title={t("activityUnavailable")}
                  retry={() => {
                    void ledger.refetch();
                    void categories.refetch();
                  }}
                />
              ) : ledger.isPending || categories.isPending ? (
                <LoadingState />
              ) : (
                <LedgerList
                  entries={ledger.data}
                  accounts={accounts.data}
                  categories={categories.data}
                  onEdit={(e) => {
                    setEditing(e);
                    setEntryOpen(true);
                  }}
                  emptyState={
                    <EmptyStateCard
                      title={t("startMoneyStory")}
                      description={t("startMoneyStoryDesc")}
                      action={
                        <Button variant="outline" onClick={add}>
                          {t("addAnEntry")}
                        </Button>
                      }
                    />
                  }
                />
              )}
            </section>
            <section className="card-surface h-fit p-5 sm:p-6">
              <div className="section-heading">
                <h2 className="text-lg font-extrabold tracking-tight">{t("moneyInBalance")}</h2>
                {summary.data.reconciliationGap === 0 ? (
                  <CheckCircle2 className="text-primary" size={20} />
                ) : (
                  <AlertTriangle className="text-destructive" size={20} />
                )}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{t("independentBalancesDesc")}</p>
              <dl className="mt-5 space-y-3 text-sm">
                <Flow label={t("periodStartingMoney")} value={summary.data.startingMoney} />
                <Flow label={t("openingBalancesAdded")} value={summary.data.openingAdditions} />
                <Flow
                  label={t("incomePlusInterest")}
                  value={addAmounts(summary.data.income, summary.data.interest)}
                />
                <Flow
                  label={t("spendingPlusFees")}
                  value={-addAmounts(summary.data.spending, summary.data.fees)}
                />
                <Flow label={t("balanceCorrections")} value={summary.data.adjustments} />
                <div className="border-t border-border pt-3 font-semibold">
                  <Flow label={t("periodEndingMoney")} value={summary.data.endingMoney} />
                </div>
              </dl>
              {summary.data.reconciliationGap !== 0 ? (
                <p
                  role="alert"
                  className="mt-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"
                >
                  {t("figuresDisagreePrefix")} <Money value={summary.data.reconciliationGap} />
                  {t("figuresDisagreeSuffix")}
                </p>
              ) : (
                <p className="mt-4 text-xs text-primary">{t("balancesAgree")}</p>
              )}
              <div className="mt-5 flex gap-3 rounded-xl bg-muted p-3">
                <ArrowLeftRight size={17} className="mt-0.5 shrink-0 text-muted-foreground" />
                <p className="text-xs leading-relaxed text-muted-foreground">
                  <Money value={summary.data.transfersTotal} /> {t("movedBetweenAccounts")}
                </p>
              </div>
              <details className="mt-5 border-t border-border pt-3">
                <summary className="cursor-pointer py-3 text-xs font-semibold text-primary">
                  {t("interestFeesCashMovements")}
                </summary>
                <dl className="mt-3 space-y-3">
                  <Flow label={t("bankAdminFees")} value={summary.data.feeBreakdown.bankFees} />
                  <Flow
                    label={t("transactionFees")}
                    value={summary.data.feeBreakdown.transactionFees}
                  />
                  <Flow label={t("transferFees")} value={summary.data.feeBreakdown.transferFees} />
                  {(["bi_fast", "online", "atm", "topup", "other"] as const).map((kind) => {
                    const val = summary.data.feeByKind?.[kind] ?? 0;
                    if (!val) return null;
                    const label = {
                      bi_fast: t("feeKindBiFast"),
                      online: t("feeKindOnline"),
                      atm: t("feeKindAtm"),
                      topup: t("feeKindTopup"),
                      other: t("feeKindOther"),
                    }[kind];
                    return <Flow key={kind} label={`↳ ${label}`} value={val} />;
                  })}
                  {(summary.data.interestTax ?? 0) > 0 && (
                    <Flow label={t("interestTaxDash")} value={summary.data.interestTax ?? 0} />
                  )}
                  <Flow label={t("bankToCash")} value={summary.data.cashOut} />
                  <Flow label={t("cashToBank")} value={summary.data.cashIn} />
                </dl>
                <h3 className="mt-5 text-xs font-extrabold tracking-tight">
                  {t("interestByAccount")}
                </h3>
                {summary.data.interestByAccount.length === 0 ? (
                  <p className="mt-2 text-xs text-muted-foreground">{t("noInterestPeriod")}</p>
                ) : (
                  <dl className="mt-3 space-y-3">
                    {summary.data.interestByAccount.map((a) => (
                      <Flow key={a.account_id} label={a.name} value={a.total} />
                    ))}
                  </dl>
                )}
                <p className="mt-4 text-xs text-muted-foreground">{t("cashMovementsNote")}</p>
              </details>
            </section>
          </div>
        </>
      )}
      <EntryDialog open={entryOpen} onOpenChange={setEntryOpen} entry={editing} />
      <AccountDialog open={accountOpen} onOpenChange={setAccountOpen} />
    </>
  );
}

function Metric({
  label,
  amount,
  hint,
  positive = false,
}: {
  label: string;
  amount: number;
  hint: string;
  positive?: boolean;
}) {
  const Icon = positive ? ArrowDownLeft : ArrowUpRight;
  return (
    <div className="metric-card">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <Icon size={16} className={positive ? "text-primary" : "text-muted-foreground"} />
      </div>
      <p className="mt-3 text-xl font-semibold tracking-tight sm:text-2xl">
        <Money value={amount} />
      </p>
      <p className="mt-2 text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}

function Flow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-right text-xs">
        <Money value={value} />
      </dd>
    </div>
  );
}

function ChartHidden() {
  const { t } = useLanguage();
  return (
    <div className="chart-empty">
      <EyeOff size={22} />
      <span>{t("chartHiddenPrivacy")}</span>
    </div>
  );
}
