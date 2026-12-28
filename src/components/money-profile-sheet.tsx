import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Label } from "./ui/label";
import { Button } from "./ui/button";
import { CurrencyInput } from "./currency-input";
import { UpgradeCard } from "./upgrade-card";
import { friendlyError, useRefreshMoney, type AccountBalance } from "@/lib/finance";
import { useLanguage, type TranslationKey } from "@/lib/i18n";
import { saveMoneyProfile, setAccountPurpose } from "@/lib/money-health";
import type { DependentsProfile, MoneyProfile, MoneySnapshot, Purpose } from "@/lib/readiness";

const PURPOSES: [Purpose, TranslationKey][] = [
  ["operasional", "purposeOperational"],
  ["darurat", "purposeEmergency"],
  ["tabungan", "purposeGoals"],
  ["investasi", "purposeInvestment"],
];

type Form = {
  dependents: DependentsProfile | "";
  debt: "" | "yes" | "no";
  estimate: number;
  multiplier: string;
  target: number;
  purposes: Record<string, Purpose | "">;
};

function initialForm(snapshot: MoneySnapshot, accounts: AccountBalance[]): Form {
  const p = snapshot.profile;
  return {
    dependents: p?.dependents_profile ?? "",
    debt: p?.has_high_interest_debt == null ? "" : p.has_high_interest_debt ? "yes" : "no",
    estimate: p?.manual_monthly_expense ?? 0,
    multiplier: p?.custom_multiplier ? String(p.custom_multiplier) : "",
    target: p?.manual_ef_target ?? 0,
    purposes: Object.fromEntries(
      accounts.map((a) => [a.account_id, snapshot.purposes[a.account_id] ?? ""]),
    ),
  };
}

/** Settings for the readiness check. Only changed values are sent; nothing here moves money. */
export function MoneyProfileSheet({
  snapshot,
  accounts,
  pro,
  open,
  onOpenChange,
}: {
  snapshot: MoneySnapshot;
  accounts: AccountBalance[];
  pro: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useLanguage();
  const refresh = useRefreshMoney();
  const [form, setForm] = useState<Form>(() => initialForm(snapshot, accounts));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // Reset only when the dialog opens, so a background refetch cannot discard what was typed.
  useEffect(() => {
    if (!open) return;
    setForm(initialForm(snapshot, accounts));
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError("");
    if (!Number.isFinite(form.estimate) || !Number.isFinite(form.target)) {
      setError(t("profileErrAmount"));
      return;
    }
    const before = initialForm(snapshot, accounts);
    const patch: Partial<MoneyProfile> = {};
    if (form.dependents !== before.dependents) patch.dependents_profile = form.dependents || null;
    if (form.debt !== before.debt)
      patch.has_high_interest_debt = form.debt ? form.debt === "yes" : null;
    if (form.estimate !== before.estimate) patch.manual_monthly_expense = form.estimate || null;
    if (form.multiplier !== before.multiplier)
      patch.custom_multiplier = form.multiplier
        ? (Number(form.multiplier) as MoneyProfile["custom_multiplier"])
        : null;
    if (form.target !== before.target) patch.manual_ef_target = form.target || null;
    setSaving(true);
    try {
      if (Object.keys(patch).length) await saveMoneyProfile(patch);
      for (const [accountId, purpose] of Object.entries(form.purposes))
        if (purpose !== before.purposes[accountId])
          await setAccountPurpose(accountId, purpose || null);
      await refresh();
      toast.success(t("profileSaved"));
      onOpenChange(false);
    } catch (e) {
      setError(friendlyError(e, t("profileErrSave")));
      // Some changes may already be saved; show the server's state behind the dialog.
      await refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("profileTitle")}</DialogTitle>
          <DialogDescription>{t("profileDesc")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error && (
            <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="plan-dependents">{t("profileDependents")}</Label>
            <select
              id="plan-dependents"
              className="native-select"
              value={form.dependents}
              onChange={(e) => set("dependents", e.target.value as Form["dependents"])}
            >
              <option value="">{t("profileDependentsUnset")}</option>
              <option value="single">{t("profileSingle")}</option>
              <option value="supporting">{t("profileSupporting")}</option>
              <option value="family">{t("profileFamily")}</option>
              <option value="irregular">{t("profileIrregular")}</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="plan-debt">{t("profileDebt")}</Label>
            <select
              id="plan-debt"
              className="native-select"
              value={form.debt}
              onChange={(e) => set("debt", e.target.value as Form["debt"])}
            >
              <option value="">{t("profileDebtUnset")}</option>
              <option value="no">{t("profileDebtNo")}</option>
              <option value="yes">{t("profileDebtYes")}</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="plan-estimate">{t("profileEstimate")}</Label>
            <CurrencyInput
              id="plan-estimate"
              value={form.estimate}
              onValueChange={(v) => set("estimate", v)}
            />
            <p className="text-xs text-muted-foreground">{t("profileEstimateHint")}</p>
          </div>

          {pro ? (
            <>
              <div className="space-y-2">
                <Label htmlFor="plan-multiplier">{t("profileMultiplier")}</Label>
                <select
                  id="plan-multiplier"
                  className="native-select"
                  value={form.multiplier}
                  onChange={(e) => set("multiplier", e.target.value)}
                >
                  <option value="">{t("profileMultiplierAuto")}</option>
                  {[3, 6, 9, 12].map((n) => (
                    <option key={n} value={n}>
                      {n}×
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="plan-target">{t("profileTarget")}</Label>
                <CurrencyInput
                  id="plan-target"
                  value={form.target}
                  onValueChange={(v) => set("target", v)}
                />
                <p className="text-xs text-muted-foreground">{t("profileTargetHint")}</p>
              </div>
              <fieldset className="space-y-3">
                <legend className="text-sm font-extrabold">{t("profilePurposes")}</legend>
                <p className="text-xs text-muted-foreground">{t("profilePurposesHint")}</p>
                {accounts.map((a) => (
                  <div key={a.account_id} className="space-y-1">
                    <Label htmlFor={`purpose-${a.account_id}`} className="break-words">
                      {a.name}
                      {a.is_active ? "" : ` (${t("profileArchived")})`}
                    </Label>
                    <select
                      id={`purpose-${a.account_id}`}
                      className="native-select"
                      value={form.purposes[a.account_id] ?? ""}
                      onChange={(e) =>
                        set("purposes", {
                          ...form.purposes,
                          [a.account_id]: e.target.value as Purpose | "",
                        })
                      }
                    >
                      <option value="">{t("purposeAuto")}</option>
                      {PURPOSES.map(([value, label]) => (
                        <option key={value} value={value}>
                          {t(label)}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </fieldset>
            </>
          ) : (
            <UpgradeCard reason={t("profileProReason")} compact />
          )}

          <div className="sticky bottom-0 -mx-6 flex gap-2 border-t-2 border-black bg-white px-6 py-3">
            <Button
              type="button"
              variant="outline"
              className="h-12 min-w-0 flex-1 px-3"
              onClick={() => onOpenChange(false)}
            >
              {t("entryCancel")}
            </Button>
            <Button type="submit" className="h-12 min-w-0 flex-1 px-3" disabled={saving}>
              {saving ? t("profileSaving") : t("profileSave")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
