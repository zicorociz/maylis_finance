import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CurrencyInput } from "./currency-input";
import { Label } from "./ui/label";
import { UpgradeCard } from "./upgrade-card";
import {
  allocateAssetClasses,
  ASSET_GROUPS,
  HORIZONS,
  RISK_PROFILES,
  type AssetGroup,
  type Horizon,
  type RiskProfile,
} from "@/lib/asset-guide";
import { friendlyError, useRefreshMoney } from "@/lib/finance";
import { useLanguage, type TranslationKey } from "@/lib/i18n";
import { saveMoneyProfile } from "@/lib/money-health";
import { formatIDR } from "@/lib/money";
import { Money, usePrivacy } from "@/lib/privacy";
import type { Assessment, MoneyProfile } from "@/lib/readiness";
import { cn } from "@/lib/utils";

const RISK: Record<RiskProfile, { label: TranslationKey; hint: TranslationKey }> = {
  conservative: { label: "assetRiskConservative", hint: "assetRiskConservativeHint" },
  moderate: { label: "assetRiskModerate", hint: "assetRiskModerateHint" },
  aggressive: { label: "assetRiskAggressive", hint: "assetRiskAggressiveHint" },
};
const HORIZON: Record<Horizon, TranslationKey> = {
  lt1: "assetHorizonShort",
  y1_3: "assetHorizonMedium",
  gt3: "assetHorizonLong",
};
const GROUP: Record<
  AssetGroup,
  { name: TranslationKey; classes: TranslationKey; note: TranslationKey; color: string }
> = {
  low: {
    name: "assetGroupLow",
    classes: "assetGroupLowClasses",
    note: "assetGroupLowNote",
    color: "bg-[#2B70FA]",
  },
  mid: {
    name: "assetGroupMid",
    classes: "assetGroupMidClasses",
    note: "assetGroupMidNote",
    color: "bg-[#8B46CE]",
  },
  growth: {
    name: "assetGroupGrowth",
    classes: "assetGroupGrowthClasses",
    note: "assetGroupGrowthNote",
    color: "bg-[#FFC83D]",
  },
};

/** Educational illustration only. The disclaimer is always on screen with it. */
export function AssetGuideCard({
  assessment,
  profile,
  pro,
}: {
  assessment: Assessment;
  profile: MoneyProfile | null;
  pro: boolean;
}) {
  const { t } = useLanguage();

  return (
    <section
      className="card-surface p-5"
      aria-labelledby="asset-guide-title"
      data-testid="asset-guide"
    >
      <p className="eyebrow">{t("assetEyebrow")}</p>
      <h2 id="asset-guide-title" className="mt-1 text-lg font-extrabold tracking-tight">
        {t("assetTitle")}
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">{t("assetIntro")}</p>
      <p
        role="note"
        className="mt-3 rounded-xl border-2 border-black bg-[#F7F3EB] p-3 text-xs font-semibold"
        data-testid="asset-disclaimer"
      >
        {t("assetDisclaimer")}
      </p>
      {pro ? (
        <Simulator assessment={assessment} profile={profile} />
      ) : (
        <>
          <ul className="mt-4 space-y-2">
            {ASSET_GROUPS.map((group) => (
              <li key={group} className="flex items-start gap-2 text-sm">
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-1 size-3.5 shrink-0 rounded-sm border-2 border-black",
                    GROUP[group].color,
                  )}
                />
                <span className="min-w-0 break-words">
                  <span className="font-extrabold">{t(GROUP[group].name)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t(GROUP[group].classes)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <UpgradeCard reason={t("assetProReason")} compact className="mt-4" />
        </>
      )}
    </section>
  );
}

function Simulator({
  assessment,
  profile,
}: {
  assessment: Assessment;
  profile: MoneyProfile | null;
}) {
  const { t } = useLanguage();
  const { hidden } = usePrivacy();
  const refresh = useRefreshMoney();
  const safe = assessment.safeAmount;
  const [risk, setRisk] = useState<RiskProfile | "">(profile?.risk_profile ?? "");
  const [horizon, setHorizon] = useState<Horizon | "">(profile?.horizon ?? "");
  const [amount, setAmount] = useState(safe ?? 0);
  const [saving, setSaving] = useState(false);

  useEffect(() => setRisk(profile?.risk_profile ?? ""), [profile?.risk_profile]);
  useEffect(() => setHorizon(profile?.horizon ?? ""), [profile?.horizon]);
  useEffect(() => setAmount(safe ?? 0), [safe]);

  async function save(patch: Partial<MoneyProfile>) {
    setSaving(true);
    try {
      await saveMoneyProfile(patch);
      await refresh();
    } catch (e) {
      toast.error(friendlyError(e, t("assetSaveError")));
      setRisk(profile?.risk_profile ?? "");
      setHorizon(profile?.horizon ?? "");
    } finally {
      setSaving(false);
    }
  }

  // Privacy mode never puts the safe amount back on screen through the simulator.
  const usable = !hidden && Number.isFinite(amount) && amount > 0 ? amount : null;
  const plan = risk && horizon ? allocateAssetClasses(usable, risk, horizon) : null;
  const ready = assessment.status === "ready" || assessment.status === "start_small";

  return (
    <div className="mt-4 space-y-4">
      <div className="space-y-2">
        <Label htmlFor="asset-risk">{t("assetRiskLabel")}</Label>
        <select
          id="asset-risk"
          className="native-select"
          value={risk}
          disabled={saving}
          onChange={(e) => {
            const value = e.target.value as RiskProfile | "";
            setRisk(value);
            void save({ risk_profile: value || null });
          }}
        >
          <option value="">{t("assetRiskUnset")}</option>
          {RISK_PROFILES.map((value) => (
            <option key={value} value={value}>
              {t(RISK[value].label)}
            </option>
          ))}
        </select>
        {risk && <p className="text-xs text-muted-foreground">{t(RISK[risk].hint)}</p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="asset-horizon">{t("assetHorizonLabel")}</Label>
        <select
          id="asset-horizon"
          className="native-select"
          value={horizon}
          disabled={saving}
          onChange={(e) => {
            const value = e.target.value as Horizon | "";
            setHorizon(value);
            void save({ horizon: value || null });
          }}
        >
          <option value="">{t("assetHorizonUnset")}</option>
          {HORIZONS.map((value) => (
            <option key={value} value={value}>
              {t(HORIZON[value])}
            </option>
          ))}
        </select>
      </div>

      {!plan ? (
        <p className="text-sm font-medium" data-testid="asset-choose">
          {t("assetChoose")}
        </p>
      ) : (
        <>
          {hidden ? (
            <p className="text-xs text-muted-foreground">{t("assetPrivacy")}</p>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="asset-amount">{t("assetAmountLabel")}</Label>
              <CurrencyInput id="asset-amount" value={amount} onValueChange={setAmount} />
              <p className="text-xs text-muted-foreground">{t("assetAmountHint")}</p>
              {!ready && (
                <p role="status" className="text-xs font-bold" data-testid="asset-practice">
                  {t("assetPractice")}
                </p>
              )}
              {ready && usable !== null && safe !== null && usable > safe && (
                <p role="status" className="text-xs font-bold" data-testid="asset-above-safe">
                  {t("assetAboveSafe", { amount: formatIDR(safe) })}
                </p>
              )}
            </div>
          )}

          <div>
            <p className="eyebrow">{t("assetMixTitle")}</p>
            <div
              className="mt-2 flex h-4 overflow-hidden rounded-full border-2 border-black bg-white"
              aria-hidden="true"
            >
              {plan.items.map((item) => (
                <div
                  key={item.group}
                  className={GROUP[item.group].color}
                  style={{ width: `${item.percent}%` }}
                />
              ))}
            </div>
            <ul className="mt-3 space-y-3">
              {plan.items
                .filter((item) => item.percent > 0)
                .map((item) => (
                  <li
                    key={item.group}
                    className="rounded-2xl border-2 border-black p-4"
                    data-testid={`asset-${item.group}`}
                  >
                    <p className="flex items-center justify-between gap-3 text-sm font-extrabold">
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-3.5 shrink-0 rounded-sm border-2 border-black",
                            GROUP[item.group].color,
                          )}
                        />
                        <span className="break-words">{t(GROUP[item.group].name)}</span>
                      </span>
                      <span className="shrink-0">{item.percent}%</span>
                    </p>
                    {item.amount !== null && (
                      <p className="mt-1 break-words text-xl font-extrabold">
                        <Money value={item.amount} />
                      </p>
                    )}
                    <p className="mt-2 break-words text-sm font-medium">
                      {t(GROUP[item.group].classes)}
                    </p>
                    <p className="mt-1 break-words text-xs text-muted-foreground">
                      {t(GROUP[item.group].note)}
                    </p>
                  </li>
                ))}
            </ul>
          </div>
          {plan.notes.map((note) => (
            <p key={note} className="text-xs font-semibold" data-testid={note}>
              {t(note)}
            </p>
          ))}
          <p className="text-xs text-muted-foreground">{t("assetLps")}</p>
        </>
      )}
    </div>
  );
}
