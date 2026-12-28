import { useCallback } from "react";
import { useLanguage, type TranslationKey } from "@/lib/i18n";
import { formatDateID, todayISO } from "@/lib/money";
import type { LedgerKindFilter } from "@/lib/finance";
import type { PocketSource } from "@/lib/pockets";

type Flavor = Exclude<LedgerKindFilter, "all">;

const FLAVOR_KEY: Record<Flavor, TranslationKey> = {
  income: "flavorIncome",
  expense: "flavorExpense",
  interest: "flavorInterest",
  fee: "flavorFee",
  transfer: "flavorTransfer",
  withdrawal: "flavorWithdrawal",
  deposit: "flavorDeposit",
  adjustment: "flavorAdjustment",
};

/** The seeded default categories keep their English names in the database (history and
 * transactions reference ids, never names); only their display is translated. */
const CATEGORY_KEY: Record<string, TranslationKey> = {
  Food: "catFood",
  Transportation: "catTransportation",
  Shopping: "catShopping",
  Bills: "catBills",
  Subscription: "catSubscription",
  Entertainment: "catEntertainment",
  Health: "catHealth",
  Education: "catEducation",
  Household: "catHousehold",
  Travel: "catTravel",
  Personal: "catPersonal",
  "Bank Fee": "catBankFee",
  Other: "catOther",
  Salary: "catSalary",
  Freelance: "catFreelance",
  Business: "catBusiness",
  Gift: "catGift",
  Cashback: "catCashback",
  Interest: "catInterest",
  "Other Income": "catOtherIncome",
};

const TYPE_KEY: Record<string, TranslationKey> = {
  bank: "accTypeBank",
  ewallet: "accTypeEwallet",
  cash: "accTypeCash",
  other: "accTypeOther",
};

export const POCKET_LABEL: Record<PocketSource, TranslationKey> = {
  bulanan: "pocketTagMonthly",
  tabungan: "pocketSavings",
  darurat: "pocketEmergency",
};

export function useLabels() {
  const { t } = useLanguage();
  const flavorLabel = useCallback((flavor: Flavor) => t(FLAVOR_KEY[flavor]), [t]);
  const categoryLabel = useCallback(
    (name: string) => {
      const key = CATEGORY_KEY[name];
      return key ? t(key) : name;
    },
    [t],
  );
  const dayLabel = useCallback(
    (date: string) => {
      const today = todayISO();
      if (date === today) return t("dayToday");
      const y = new Date(today + "T00:00:00Z");
      y.setUTCDate(y.getUTCDate() - 1);
      return date === y.toISOString().slice(0, 10) ? t("dayYesterday") : formatDateID(date);
    },
    [t],
  );
  const typeLabel = useCallback(
    (type: string | null | undefined) => t(TYPE_KEY[type ?? "other"] ?? "accTypeOther"),
    [t],
  );
  return { flavorLabel, categoryLabel, dayLabel, typeLabel };
}
