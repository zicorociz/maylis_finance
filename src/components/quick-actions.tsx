import { Link } from "@tanstack/react-router";
import { ArrowLeftRight, Banknote, ShoppingBag, Smartphone } from "lucide-react";
import type { EntryPreset } from "./entry-dialog";
import { useLanguage } from "@/lib/i18n";

const TILE =
  "flex min-h-[84px] min-w-0 flex-col items-center justify-center gap-2 rounded-2xl bg-tint px-1 py-3 text-center text-xs font-semibold text-brand transition-opacity hover:opacity-85";

export function QuickActions({ onPick }: { onPick: (mode: EntryPreset["mode"]) => void }) {
  const { t } = useLanguage();
  return (
    <section aria-labelledby="quick-title">
      <h2 id="quick-title" className="mb-3 text-base font-semibold">
        {t("homeQuick")}
      </h2>
      <div className="grid grid-cols-4 gap-2.5">
        <button type="button" className={TILE} onClick={() => onPick("transfer")}>
          <ArrowLeftRight size={22} aria-hidden="true" />
          {t("homeTransfer")}
        </button>
        <button type="button" className={TILE} onClick={() => onPick("topup")}>
          <Smartphone size={22} aria-hidden="true" />
          {t("homeTopup")}
        </button>
        <button type="button" className={TILE} onClick={() => onPick("atm")}>
          <Banknote size={22} aria-hidden="true" />
          {t("homeWithdraw")}
        </button>
        <Link to="/app/money-plan" hash="beli" className={TILE} data-testid="quick-buy">
          <ShoppingBag size={22} aria-hidden="true" />
          {t("homeBuy")}
        </Link>
      </div>
    </section>
  );
}
