/** IDR with up to two decimal places. Inputs never remove signs or separators.
 * Inputs use one decimal dot or comma, without currency symbols/group separators.
 * RPC amounts are canonical decimal strings; Postgres NUMERIC is authoritative.
 */
export const MAX_AMOUNT = 999_999_999_999.99;
const currency = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
export function toMinor(value: number): number {
  if (!Number.isFinite(value)) throw new Error("Invalid monetary value");
  const minor = Math.round(value * 100);
  if (!Number.isSafeInteger(minor) || Number(value.toFixed(2)) !== value)
    throw new Error("Unsupported monetary precision or range");
  return minor;
}
export function parseAmount(input: string, allowNegative = false): number {
  const s = input.trim();
  const pattern = allowNegative ? /^-?\d+(?:[.,]\d{1,2})?$/ : /^\d+(?:[.,]\d{1,2})?$/;
  if (!pattern.test(s))
    throw new Error("Use digits and up to two decimals, without thousands separators.");
  const n = Number(s.replace(",", "."));
  if (!Number.isFinite(n) || Math.abs(n) > MAX_AMOUNT)
    throw new Error("Amount is outside the supported range.");
  return toMinor(n) / 100;
}
export function decimalAmount(value: number): string {
  return (toMinor(value) / 100).toFixed(2);
}
export function addAmounts(...values: number[]): number {
  try {
    const cents = values.reduce((sum, value) => sum + toMinor(value), 0);
    return Number.isSafeInteger(cents) ? cents / 100 : NaN;
  } catch {
    return NaN;
  }
}
export function formatAmountInput(input: string): string {
  return String(parseAmount(input));
}
export function formatIDR(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "Unavailable";
  const n = Number(value);
  if (!Number.isFinite(n)) return "Unavailable";
  try {
    toMinor(n);
    return currency.format(n).replace(/\s/g, "");
  } catch {
    return "Unavailable";
  }
}
export function formatSignedIDR(value: number): string {
  return value > 0 ? "+" + formatIDR(value) : formatIDR(value);
}
/** A single booking timezone, shared with public.book_today(). */
export function todayISO(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
let dateLocale = "en-GB";
/** Dates follow the interface language; the language provider keeps this in step. */
export function setDateLanguage(lang: "id" | "en") {
  dateLocale = lang === "id" ? "id-ID" : "en-GB";
}
export function formatDateID(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? date
    : new Intl.DateTimeFormat(dateLocale, {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }).format(d);
}
export function formatDayLabel(date: string): string {
  const today = todayISO();
  if (date === today) return "Today";
  const y = new Date(today + "T00:00:00Z");
  y.setUTCDate(y.getUTCDate() - 1);
  return date === y.toISOString().slice(0, 10) ? "Yesterday" : formatDateID(date);
}

/** Rp1.000 expressed in minor units (sen). */
const THOUSAND_RUPIAH = 100_000;
/** Targets round up to whole Rp1.000, on integer minor units. */
export function roundUpThousand(minor: number): number {
  return Math.ceil(minor / THOUSAND_RUPIAH) * THOUSAND_RUPIAH;
}
