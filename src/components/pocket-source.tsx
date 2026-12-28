import { Label } from "./ui/label";
import type { LedgerEntry, PocketSummary } from "@/lib/finance";
import { useLanguage, type TranslationKey } from "@/lib/i18n";
import { formatIDR, toMinor } from "@/lib/money";
import {
  derivePockets,
  simulatePurchase,
  withoutExpense,
  type PocketInput,
  type PocketSource,
  type Pockets,
} from "@/lib/pockets";
import { usePrivacy } from "@/lib/privacy";
import { cn } from "@/lib/utils";

const SOURCES: { value: PocketSource; label: TranslationKey; of: (p: Pockets) => number }[] = [
  { value: "bulanan", label: "sourceMonthly", of: (p) => p.monthly },
  { value: "tabungan", label: "pocketSavings", of: (p) => p.savings },
  { value: "darurat", label: "pocketEmergency", of: (p) => p.emergency },
];
const isAmount = (value: number) => {
  try {
    return toMinor(value) >= 0;
  } catch {
    return false;
  }
};

/** Which pocket pays for an expense, with its effect. The server makes the final check. */
export function PocketSourcePicker({
  summary,
  original,
  amount,
  fee,
  value,
  onChange,
  confirmed,
  onConfirm,
}: {
  summary: PocketSummary;
  /** The entry being edited; its own cost is given back before the preview. */
  original: LedgerEntry | null;
  amount: number;
  fee: number;
  value: PocketSource;
  onChange: (value: PocketSource) => void;
  confirmed: boolean;
  onConfirm: (value: boolean) => void;
}) {
  const { t } = useLanguage();
  const { hidden } = usePrivacy();
  const mask = (n: number) => (hidden ? "••••••" : formatIDR(n));
  const input: PocketInput =
    original?.transactionType === "expense"
      ? withoutExpense(summary, {
          amount: original.amount,
          fee: original.fee,
          source: original.pocket ?? "bulanan",
        })
      : summary;
  const now = derivePockets(input);
  const result =
    isAmount(amount) && amount > 0 && isAmount(fee)
      ? simulatePurchase(input, { amount, fee, source: value })
      : null;

  let effect: string | null = null;
  let bad = false;
  if (result?.status === "pocket_short") {
    effect = t("sourceShort", { amount: mask(result.missing) });
    bad = true;
  } else if (result?.after && value === "bulanan") {
    bad = result.status === "over_budget";
    effect = bad
      ? t("sourceOver", { amount: mask(result.after.shortage) })
      : t("sourceMonthlyAfter", {
          monthly: mask(result.after.monthly),
          daily: mask(result.after.daily),
        });
  } else if (result?.after)
    effect = t("sourcePocketAfter", {
      amount: mask(value === "tabungan" ? result.after.savings : result.after.emergency),
    });

  return (
    <fieldset className="space-y-2" data-testid="pocket-source">
      <legend className="text-sm font-medium">{t("sourceTitle")}</legend>
      <div className="grid gap-2">
        {SOURCES.map((source) => (
          <label
            key={source.value}
            className={cn(
              "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
              value === source.value ? "border-brand bg-tint" : "border-input bg-card",
            )}
          >
            <input
              type="radio"
              name="pocket-source"
              className="size-4 shrink-0 accent-[var(--brand)]"
              value={source.value}
              checked={value === source.value}
              onChange={() => onChange(source.value)}
            />
            <span className="min-w-0 flex-1 break-words text-sm font-semibold">
              {t(source.label)}
            </span>
            <span className="shrink-0 text-right text-xs text-muted-foreground">
              {t("sourceAvailable", { amount: mask(source.of(now)) })}
            </span>
          </label>
        ))}
      </div>
      {effect && (
        <p
          aria-live="polite"
          data-testid="source-effect"
          className={cn("text-xs font-medium", bad ? "text-danger" : "text-muted-foreground")}
        >
          {effect}
        </p>
      )}
      {value === "darurat" && (
        <div className="flex items-center gap-3 rounded-xl bg-warning p-3 text-warning-foreground">
          <input
            id="source-confirm"
            type="checkbox"
            className="size-5 shrink-0"
            checked={confirmed}
            onChange={(e) => onConfirm(e.target.checked)}
          />
          <Label htmlFor="source-confirm" className="leading-snug">
            {t("sourceConfirm")}
          </Label>
        </div>
      )}
    </fieldset>
  );
}
