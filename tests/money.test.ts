import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAmount, formatIDR, decimalAmount, todayISO } from "../src/lib/money.ts";
test("FIN-11 decimal separators preserve intended cents", () => {
  assert.equal(parseAmount("12.34"), 12.34);
  assert.equal(parseAmount("12,34"), 12.34);
  assert.equal(parseAmount("500"), 500);
  assert.equal(decimalAmount(12.3), "12.30");
  assert.match(formatIDR(12.34), /12,34/);
});
test("FIN-10/11 malformed money is rejected, not stripped", () => {
  for (const x of [
    "-500",
    "NaN",
    "Infinity",
    "1.234,56",
    "1,234.56",
    "Rp500",
    "1e3",
    "12.345",
    "",
    ".50",
    "1 000",
  ])
    assert.throws(() => parseAmount(x));
  assert.equal(parseAmount("-5.25", true), -5.25);
});
test("APP-03 unavailable amounts never format as zero", () => {
  for (const x of [undefined, null, NaN, Infinity, "NaN"])
    assert.equal(formatIDR(x), "Unavailable");
  assert.equal(formatIDR(0), "Rp0");
});
test("FIN-07 day boundary uses Jakarta independently of browser timezone", () => {
  assert.equal(todayISO(new Date("2026-09-17T18:00:00Z")), "2026-09-18");
  assert.equal(todayISO(new Date("2026-09-17T16:59:59Z")), "2026-09-17");
});
