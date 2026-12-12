import { todayISO } from "./money";
import type { TranslationKey } from "./i18n";

/** Translation key per fee channel the server reports; unknown channels fall back to their raw name. */
export const CHANNEL_KEY: Record<string, TranslationKey> = {
  admin: "feeChAdmin",
  transaction: "feeChTransaction",
  bi_fast: "feeChBiFast",
  online: "feeChOnline",
  skn: "feeChSkn",
  rtgs: "feeChRtgs",
  topup: "feeChTopup",
  atm: "feeChAtm",
  qris: "feeChQris",
  other: "feeChOther",
};

/** Current Jakarta month, first day through today. The report is always about "this month". */
export function currentMonthRange(now = new Date()) {
  const today = todayISO(now);
  return { from: today.slice(0, 8) + "01", through: today };
}

/** share_bp (basis points, from SQL) as a display percentage with one decimal. */
export function percentText(shareBp: number, lang: string): string {
  const text = (shareBp / 100).toFixed(1);
  return lang === "id" ? text.replace(".", ",") : text;
}
