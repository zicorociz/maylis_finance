import { test } from "node:test";
import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { MONEY_QUERY_ROOTS, refreshMoneyQueries } from "../src/lib/cache.ts";
import {
  mapFeeLeak,
  reconcileResultSchema,
  reconciliationStatusSchema,
} from "../src/lib/contracts.ts";
import { reconcileBadge, STALE_AFTER_DAYS } from "../src/lib/reconcile.ts";

const id = "11111111-1111-4111-8111-111111111111";
const report = {
  locked: false,
  from: "2026-12-01",
  to: "2026-12-12",
  as_of: "2026-12-12",
  account_id: null,
  total: "9000.00",
  interest_tax: "20.00",
  by_bank: [
    {
      bank: "BCA",
      total: "6000.00",
      share_bp: 6667,
      by_kind: { admin: "5000.00", bi_fast: "1000.00" },
      account_ids: [id],
    },
    {
      bank: "Jago",
      total: "3000.00",
      share_bp: 3333,
      by_kind: { online: "3000.00" },
      account_ids: [id],
    },
  ],
  by_kind: [
    { kind: "admin", total: "5000.00", share_bp: 5556 },
    { kind: "online", total: "3000.00", share_bp: 3333 },
    { kind: "bi_fast", total: "1000.00", share_bp: 1111 },
  ],
  projection: { basis: "average_3m", months_used: 3, monthly: "9000.00", annual: "108000.00" },
};

test("RECON-UI-01 badge states follow the booking date, never the browser clock", () => {
  const today = "2026-12-12";
  assert.deepEqual(reconcileBadge(undefined, today), {
    state: "never",
    days: null,
    drifted: false,
  });
  assert.equal(
    reconcileBadge({ last_reconciled_date: null, balance_drifted: false }, today).state,
    "never",
  );
  assert.deepEqual(reconcileBadge({ last_reconciled_date: today, balance_drifted: false }, today), {
    state: "recent",
    days: 0,
    drifted: false,
  });
  const edge = new Date(Date.parse(today + "T00:00:00Z") - STALE_AFTER_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  assert.equal(
    reconcileBadge({ last_reconciled_date: edge, balance_drifted: false }, today).state,
    "recent",
  );
  assert.equal(
    reconcileBadge({ last_reconciled_date: "2026-11-11", balance_drifted: true }, today).state,
    "stale",
  );
  assert.equal(
    reconcileBadge({ last_reconciled_date: "2026-11-11", balance_drifted: true }, today).drifted,
    true,
  );
  assert.equal(
    reconcileBadge({ last_reconciled_date: "2026-12-20", balance_drifted: false }, today).days,
    0,
  );
  assert.throws(() =>
    reconcileBadge({ last_reconciled_date: "nope", balance_drifted: false }, today),
  );
});

test("RECON-UI-02 the fee report maps exact money and keeps every breakdown honest", () => {
  const mapped = mapFeeLeak(report);
  assert.equal(mapped.total, 9000);
  assert.equal(mapped.byBank[0]?.bank, "BCA");
  assert.equal(mapped.byBank[0]?.byKind["admin"], 5000);
  assert.equal(mapped.projection?.annual, 108000);
  assert.equal(mapped.projection?.basis, "average_3m");
  assert.throws(() => mapFeeLeak({ ...report, total: "9000.01" }), /Inconsistent/);
  assert.throws(
    () => mapFeeLeak({ ...report, by_kind: [{ kind: "admin", total: "1.00", share_bp: 1 }] }),
    /Inconsistent/,
  );
});

test("RECON-UI-03 malformed or unexpected fee reports are errors, never zero", () => {
  for (const bad of [
    null,
    {},
    { ...report, total: "NaN" },
    { ...report, total: null },
    { ...report, extra: 1 },
    { ...report, projection: { ...report.projection, basis: "forever" } },
    { ...report, projection: { ...report.projection, months_used: 4 } },
    { ...report, by_bank: [{ ...report.by_bank[0], share_bp: 10001 }, report.by_bank[1]] },
    { ...report, by_bank: [{ ...report.by_bank[0], total: "1.001" }, report.by_bank[1]] },
  ])
    assert.throws(() => mapFeeLeak(bad));
});

test("RECON-UI-04 reconcile responses and statuses are strict", () => {
  const ok = {
    id,
    accountId: id,
    date: "2026-12-12",
    statementBalance: "950.00",
    computedBalance: "900.00",
    delta: "50.00",
    adjustmentId: id,
  };
  assert.equal(reconcileResultSchema.parse(ok).delta, 50);
  assert.equal(reconcileResultSchema.parse({ ...ok, adjustmentId: null }).adjustmentId, null);
  assert.throws(() => reconcileResultSchema.parse({ ...ok, delta: "NaN" }));
  assert.throws(() => reconcileResultSchema.parse({ ...ok, surprise: true }));
  const status = {
    account_id: id,
    user_id: id,
    last_reconciled_date: null,
    last_reconciled_at: null,
    last_statement_balance: null,
    last_delta: null,
    reconciliation_count: 0,
    balance_drifted: false,
  };
  assert.equal(reconciliationStatusSchema.parse(status).reconciliation_count, 0);
  assert.throws(() => reconciliationStatusSchema.parse({ ...status, reconciliation_count: -1 }));
});

test("RECON-UI-05 every money mutation refreshes reconciliation and fee-leak queries", async () => {
  assert.ok(MONEY_QUERY_ROOTS.includes("reconciliation"));
  assert.ok(MONEY_QUERY_ROOTS.includes("fee-leak"));
  const client = new QueryClient();
  for (const root of MONEY_QUERY_ROOTS) client.setQueryData([root, "x"], 1);
  assert.equal(await refreshMoneyQueries(client), true);
  for (const root of MONEY_QUERY_ROOTS)
    assert.equal(client.getQueryState([root, "x"])?.isInvalidated, true, root);
});

test("RECON-UI-06 a locked (Free) report carries only the total and rejects any hidden detail", () => {
  const locked = {
    from: "2026-12-01",
    to: "2026-12-12",
    as_of: "2026-12-12",
    account_id: null,
    total: "9000.00",
    interest_tax: "0",
    by_bank: [],
    by_kind: [],
    projection: null,
    locked: true,
  };
  const mapped = mapFeeLeak(locked);
  assert.equal(mapped.locked, true);
  assert.equal(mapped.total, 9000);
  assert.equal(mapped.projection, null);
  assert.throws(() => mapFeeLeak({ ...locked, projection: report.projection }), /Inconsistent/);
  assert.throws(() => mapFeeLeak({ ...report, projection: null }), /Inconsistent/);
});
