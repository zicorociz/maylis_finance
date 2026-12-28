import { useEffect, useRef, useState } from "react";
import { CurrencyInput } from "./currency-input";
import { EntryDialog, type EntryPreset } from "./entry-dialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { useAuth } from "@/lib/auth";
import { useAccounts, type PocketSummary } from "@/lib/finance";
import { useLanguage, type TranslationKey } from "@/lib/i18n";
import { formatIDR } from "@/lib/money";
import {
  accountsCovering,
  simulatePurchase,
  type Pockets,
  type PocketSource,
  type PurchaseResult,
} from "@/lib/pockets";
import { usePrivacy } from "@/lib/privacy";
import { cn } from "@/lib/utils";

const NAME: Record<PocketSource, TranslationKey> = {
  bulanan: "pocketTagMonthly",
  tabungan: "pocketSavings",
  darurat: "pocketEmergency",
};
const FIGURES: { label: TranslationKey; of: (p: Pockets) => number; only?: PocketSource }[] = [
  { label: "buyDaily", of: (p) => p.daily },
  { label: "buyMonthly", of: (p) => p.monthly },
  { label: "buySavings", of: (p) => p.savings },
  { label: "buyEmergency", of: (p) => p.emergency, only: "darurat" },
];

/** Compare paying from monthly money or savings. Nothing is saved until "Record" is submitted. */
export function PurchaseSimulator({ summary }: { summary: PocketSummary }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { hidden } = usePrivacy();
  const accounts = useAccounts(user?.id).data;
  const [name, setName] = useState("");
  const [price, setPrice] = useState(0);
  const [preset, setPreset] = useState<EntryPreset>();
  const [open, setOpen] = useState(false);
  const section = useRef<HTMLElement>(null);

  // The home shortcut links to #beli, but this section only exists once the data has loaded.
  useEffect(() => {
    if (window.location.hash === "#beli") section.current?.scrollIntoView({ block: "start" });
  }, []);

  const mask = (value: number) => (hidden ? "••••••" : formatIDR(value));
  const valid = Number.isFinite(price) && price > 0;
  const run = (source: PocketSource) => simulatePurchase(summary, { amount: price, source });
  const payable = valid && accounts ? accountsCovering(accounts, price) : null;

  function option(source: PocketSource, result: PurchaseResult) {
    const { before, after } = result;
    const status =
      "missing" in result
        ? t(result.status === "pocket_short" ? "buyShort" : "buyNoMoney", {
            amount: mask(result.missing),
          })
        : t(result.status === "ok" ? "buyOk" : "buyOver");
    return (
      <div
        key={source}
        data-testid={`buy-${source}`}
        className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface p-3"
      >
        <h3 className="break-words text-sm font-bold">
          {t("buyFrom", { pocket: t(NAME[source]) })}
        </h3>
        <p
          className={cn(
            "mt-1 break-words text-xs font-semibold",
            result.status === "ok" ? "text-success" : "text-danger",
          )}
        >
          {status}
        </p>
        <dl className="mt-3 flex-1 space-y-2.5">
          {FIGURES.filter((f) => !f.only || f.only === source).map((f) => {
            const changed = after !== null && f.of(after) !== f.of(before);
            return (
              <div key={f.label}>
                <dt className="text-xs text-muted-foreground">{t(f.label)}</dt>
                <dd className="break-words text-sm font-bold tabular-nums">
                  {after ? mask(f.of(after)) : "—"}
                </dd>
                {changed && (
                  <dd className="break-words text-xs text-muted-foreground">
                    {t("buyWas", { amount: mask(f.of(before)) })}
                  </dd>
                )}
              </div>
            );
          })}
        </dl>
        <Button
          type="button"
          variant={source === "bulanan" ? "default" : "outline"}
          className="mt-3 w-full px-2"
          disabled={!after}
          aria-label={`${t("buyRecord")}: ${t("buyFrom", { pocket: t(NAME[source]) })}`}
          onClick={() => {
            setPreset({
              mode: "expense",
              amount: price,
              pocket: source,
              ...(name.trim() ? { description: name.trim() } : {}),
            });
            setOpen(true);
          }}
        >
          {t("buyRecord")}
        </Button>
      </div>
    );
  }

  return (
    <section
      ref={section}
      id="beli"
      className="card-surface scroll-mt-20 p-5"
      aria-labelledby="buy-title"
      data-testid="purchase-simulator"
    >
      <h2 id="buy-title" className="text-lg font-bold tracking-tight">
        {t("buyTitle")}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("buyBody")}</p>
      <div className="mt-4 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="buy-price">{t("buyPrice")}</Label>
          <CurrencyInput id="buy-price" value={price} onValueChange={setPrice} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="buy-name">{t("buyName")}</Label>
          <Input
            id="buy-name"
            maxLength={100}
            value={name}
            placeholder={t("buyNamePlaceholder")}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
      </div>
      {valid && (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3" aria-live="polite">
            {option("bulanan", run("bulanan"))}
            {option("tabungan", run("tabungan"))}
          </div>
          {payable && (
            <p className="mt-3 text-xs text-muted-foreground" data-testid="buy-accounts">
              {payable.length
                ? t("buyPayable", { names: payable.map((a) => a.name).join(", ") })
                : t("buyNotPayable")}
            </p>
          )}
          <details className="mt-2">
            <summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-brand">
              {t("buyMoreEmergency")}
            </summary>
            {option("darurat", run("darurat"))}
          </details>
        </>
      )}
      <EntryDialog open={open} onOpenChange={setOpen} preset={preset} />
    </section>
  );
}
