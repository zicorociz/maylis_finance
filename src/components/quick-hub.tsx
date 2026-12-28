import type { ReactNode } from "react";
import { ArrowRight, Plus, ReceiptText } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { Money, usePrivacy } from "@/lib/privacy";
import { formatIDR } from "@/lib/money";

type QuickHubProps = {
  firstName: string;
  totalMoney: number | undefined;
  status: "loading" | "error" | "ready";
  onAddEntry: () => void;
  onOpenDashboard: () => void;
  /** This month's bank fees and the yearly projection; omitted until loaded (never shown as zero). */
  feeTeaser?: { total: number; annual?: number | undefined } | undefined;
  /** Secondary cards shown below the two main actions. */
  children?: ReactNode;
};

// Shared Neo-Brutalism "press" behaviour for the two large, thumb-friendly buttons.
const PRESS =
  "w-full cursor-pointer rounded-2xl border-2 border-black p-6 text-left shadow-[6px_6px_0px_0px_#000000] transition-all hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[3px_3px_0px_0px_#000000] active:translate-x-[4px] active:translate-y-[4px] active:shadow-none";

export function QuickHub({
  firstName,
  totalMoney,
  status,
  onAddEntry,
  onOpenDashboard,
  feeTeaser,
  children,
}: QuickHubProps) {
  const { t } = useLanguage();
  const { hidden } = usePrivacy();
  const showTeaser =
    feeTeaser !== undefined && (feeTeaser.total > 0 || (feeTeaser.annual ?? 0) > 0);
  return (
    <section aria-labelledby="quick-hub-title" className="mx-auto w-full max-w-xl">
      <p className="eyebrow">{t("hubEyebrow")}</p>
      <h1 id="quick-hub-title" className="page-title mt-2">
        {t("hubGreeting", { name: firstName })}
      </h1>
      <p className="mt-2 text-sm font-medium text-[#222222]">{t("hubAsk")}</p>

      <div className="mt-6 grid gap-5">
        <button
          type="button"
          onClick={onAddEntry}
          data-testid="hub-add-entry"
          className={`${PRESS} bg-[#2B70FA] text-white`}
        >
          <span className="flex size-14 items-center justify-center rounded-xl border-2 border-black bg-white text-[#111111] shadow-[3px_3px_0px_0px_#000000]">
            <Plus size={30} strokeWidth={3} aria-hidden="true" />
          </span>
          <span className="mt-4 block text-2xl font-extrabold tracking-tight">
            {t("hubAddTitle")}
          </span>
          <span className="mt-1 block text-sm font-medium">{t("hubAddDesc")}</span>
        </button>

        <button
          type="button"
          onClick={onOpenDashboard}
          data-testid="hub-open-dashboard"
          className={`${PRESS} bg-white text-[#111111]`}
        >
          <span className="eyebrow block">{t("hubTotalEyebrow")}</span>
          <span
            data-testid="hub-total-money"
            aria-busy={status === "loading"}
            className="mt-2 block break-words text-3xl font-extrabold text-[#111111] sm:text-4xl"
          >
            {status === "ready" && totalMoney !== undefined ? (
              <Money value={totalMoney} />
            ) : status === "error" ? (
              <span className="text-base font-semibold">{t("hubTotalError")}</span>
            ) : (
              <span className="text-base font-semibold">{t("hubTotalLoading")}</span>
            )}
          </span>
          <span className="mt-4 inline-flex items-center gap-2 rounded-xl border-2 border-black bg-[#8B46CE] px-4 py-2 font-semibold text-white shadow-[3px_3px_0px_0px_#000000]">
            {t("hubOpenDashboard")}
            <ArrowRight size={16} aria-hidden="true" />
          </span>
        </button>

        {children}

        {showTeaser && feeTeaser && (
          <button
            type="button"
            onClick={onOpenDashboard}
            data-testid="hub-fee-teaser"
            className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-2xl border-2 border-black bg-white p-4 text-left shadow-[4px_4px_0px_0px_#000000] transition-all active:translate-x-[3px] active:translate-y-[3px] active:shadow-none"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border-2 border-black bg-[#FFC83D]">
              <ReceiptText size={20} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block break-words text-sm font-extrabold">
                {t("hubFeeTeaser", { amount: hidden ? "••••••" : formatIDR(feeTeaser.total) })}
              </span>
              {feeTeaser.annual !== undefined && (
                <span className="block break-words text-xs text-muted-foreground">
                  {t("hubFeeTeaserProjection", {
                    amount: hidden ? "••••••" : formatIDR(feeTeaser.annual),
                  })}
                </span>
              )}
            </span>
            <span className="shrink-0 text-xs font-bold underline underline-offset-2">
              {t("hubFeeTeaserCta")}
            </span>
          </button>
        )}
      </div>
    </section>
  );
}
