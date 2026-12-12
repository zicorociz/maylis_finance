import { useMemo, useState } from "react";
import { ChevronDown, EyeOff, ReceiptText, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { useAccounts, useFeeLeak, type FeeLeakReport } from "@/lib/finance";
import { useLanguage } from "@/lib/i18n";
import { CHANNEL_KEY, currentMonthRange, percentText } from "@/lib/fee-leak";
import { formatDateID, formatIDR } from "@/lib/money";
import { Money, usePrivacy } from "@/lib/privacy";
import { cn } from "@/lib/utils";
import { UpgradeCard } from "@/components/upgrade-card";

function projectionBasisText(
  projection: NonNullable<FeeLeakReport["projection"]>,
  t: ReturnType<typeof useLanguage>["t"],
) {
  return projection.basis === "month_to_date"
    ? t("leakBasisMtd")
    : t("leakBasisAvg", { n: projection.monthsUsed });
}

export function FeeLeakCard() {
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  const { hidden } = usePrivacy();
  const channelLabel = (kind: string) => {
    const key = CHANNEL_KEY[kind];
    return key ? t(key) : kind;
  };
  const range = useMemo(() => currentMonthRange(), []);
  const [accountId, setAccountId] = useState("");
  const [open, setOpen] = useState(false);
  const accounts = useAccounts(user?.id);
  const report = useFeeLeak(user?.id, range, accountId || undefined);
  const data = report.data;

  return (
    <section
      className="card-surface mb-6 p-5 sm:p-6"
      aria-labelledby="fee-leak-title"
      data-testid="fee-leak-card"
    >
      <p className="eyebrow">{t("leakEyebrow")}</p>
      <h2 id="fee-leak-title" className="mt-1 text-lg font-extrabold tracking-tight">
        {t("leakTitle")}
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        {t("leakRange", { from: formatDateID(range.from), to: formatDateID(range.through) })}
      </p>

      {report.isError ? (
        <div role="alert" className="mt-4 rounded-2xl border-2 border-black bg-white p-4">
          <p className="text-sm font-extrabold">{t("leakError")}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t("leakErrorBody")}</p>
          <Button variant="outline" className="mt-3 h-11" onClick={() => void report.refetch()}>
            {t("tryAgain")}
          </Button>
        </div>
      ) : !data ? (
        <div role="status" className="mt-4 space-y-3" aria-busy="true">
          <div className="h-10 w-44 animate-pulse rounded-lg bg-muted" />
          <div className="h-3 w-full animate-pulse rounded-full bg-muted" />
        </div>
      ) : (
        <>
          <p
            data-testid="fee-leak-total"
            className="mt-3 break-words text-3xl font-extrabold tracking-tight sm:text-4xl"
          >
            <Money value={data.total} />
          </p>
          {data.locked || !data.projection ? (
            <UpgradeCard className="mt-4" reason={t("leakLockedTitle")} compact />
          ) : (
            <>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span
                  data-testid="fee-leak-projection"
                  className="inline-flex max-w-full items-center gap-1.5 rounded-xl border-2 border-black bg-[#8B46CE] px-3 py-1.5 text-sm font-bold text-white shadow-[3px_3px_0px_0px_#000000]"
                >
                  <TrendingUp className="size-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 break-words">
                    <ProjectionText annual={data.projection.annual} />
                  </span>
                </span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {projectionBasisText(data.projection, t)}
              </p>

              {data.byBank.length === 0 ? (
                <div className="mt-5 rounded-2xl border-2 border-dashed border-black p-4">
                  <p className="flex items-center gap-2 text-sm font-extrabold">
                    <ReceiptText className="size-4" aria-hidden="true" />
                    {t("leakEmptyTitle")}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{t("leakEmptyBody")}</p>
                </div>
              ) : (
                <div className="mt-5">
                  <p className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground">
                    {t("leakTopBanks")}
                  </p>
                  {hidden && (
                    <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                      <EyeOff className="size-3.5" aria-hidden="true" />
                      {t("chartHiddenPrivacy")}
                    </p>
                  )}
                  <ul className="mt-3 space-y-4">
                    {data.byBank.slice(0, 3).map((bank) => (
                      <BankRow
                        key={bank.bank}
                        bank={bank}
                        hidden={hidden}
                        lang={lang}
                        channelLabel={channelLabel}
                        limitChannels={3}
                        pctLabel={(bp) => t("leakShare", { pct: percentText(bp, lang) })}
                      />
                    ))}
                  </ul>
                </div>
              )}

              {data.interestTax > 0 && (
                <p className="mt-4 text-xs text-muted-foreground">
                  {t("leakTaxNote", {
                    amount: hidden ? "••••••" : formatIDR(data.interestTax),
                  })}
                </p>
              )}

              <Button
                variant="outline"
                className="mt-4 h-11 w-full justify-between"
                aria-expanded={open}
                aria-controls="fee-leak-detail"
                onClick={() => setOpen((v) => !v)}
              >
                {open ? t("leakHideDetail") : t("leakShowDetail")}
                <ChevronDown
                  className={cn("size-4 transition-transform", open && "rotate-180")}
                  aria-hidden="true"
                />
              </Button>
              {open && (
                <div id="fee-leak-detail" className="mt-4 space-y-5" data-testid="fee-leak-detail">
                  <label className="block space-y-1 text-xs font-bold">
                    {t("leakAccountFilter")}
                    <select
                      className="native-select"
                      value={accountId}
                      onChange={(e) => setAccountId(e.target.value)}
                    >
                      <option value="">{t("leakAllAccounts")}</option>
                      {(accounts.data ?? []).map((a) => (
                        <option key={a.account_id} value={a.account_id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {data.byBank.length > 3 && (
                    <ul className="space-y-4">
                      {data.byBank.slice(3).map((bank) => (
                        <BankRow
                          key={bank.bank}
                          bank={bank}
                          hidden={hidden}
                          lang={lang}
                          channelLabel={channelLabel}
                          pctLabel={(bp) => t("leakShare", { pct: percentText(bp, lang) })}
                        />
                      ))}
                    </ul>
                  )}
                  {data.byKind.length > 0 && (
                    <div>
                      <p className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground">
                        {t("leakByChannel")}
                      </p>
                      <ul className="mt-2 divide-y-2 divide-black rounded-2xl border-2 border-black bg-white">
                        {data.byKind.map((k) => (
                          <li
                            key={k.kind}
                            className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm"
                          >
                            <span className="min-w-0 break-words font-medium">
                              {channelLabel(k.kind)}
                            </span>
                            <Money value={k.total} className="shrink-0 font-bold" />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

function ProjectionText({ annual }: { annual: number }) {
  const { t } = useLanguage();
  const { hidden } = usePrivacy();
  // The amount sits inside a translated sentence; Money would hide it, so split around the token.
  const [before = "", after = ""] = t("leakProjection", { amount: "\u0000" }).split("\u0000");
  return (
    <>
      {before}
      {hidden ? "••••••" : <Money value={annual} />}
      {after}
    </>
  );
}

function BankRow({
  bank,
  hidden,
  lang,
  channelLabel,
  pctLabel,
  limitChannels,
}: {
  bank: FeeLeakReport["byBank"][number];
  hidden: boolean;
  lang: string;
  channelLabel: (kind: string) => string;
  pctLabel: (shareBp: number) => string;
  limitChannels?: number;
}) {
  const channels = Object.entries(bank.byKind)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limitChannels);
  return (
    <li data-testid="fee-leak-bank">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 break-words text-sm font-extrabold">{bank.bank}</span>
        <Money value={bank.total} className="shrink-0 text-sm font-bold" />
      </div>
      {!hidden && (
        <div
          className="mt-1.5 h-3 overflow-hidden rounded-full border-2 border-black bg-white"
          role="img"
          aria-label={`${bank.bank}: ${percentText(bank.shareBp, lang)}%`}
        >
          <div
            className="h-full bg-[#2B70FA]"
            style={{ width: `${Math.max(2, Math.min(100, bank.shareBp / 100))}%` }}
          />
        </div>
      )}
      {!hidden && <p className="mt-1 text-xs text-muted-foreground">{pctLabel(bank.shareBp)}</p>}
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {channels.map(([kind, amount]) => (
          <li
            key={kind}
            className="max-w-full rounded-full border-2 border-black bg-white px-2 py-0.5 text-[11px] font-bold"
          >
            {channelLabel(kind)} · <Money value={amount} />
          </li>
        ))}
      </ul>
    </li>
  );
}
