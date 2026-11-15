import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
export async function readTests({
  test,
  fixture,
  q,
  scalar,
  role,
  owner,
  provision,
  account,
  entry,
  tx,
  tr,
  balance,
  rejects,
  today,
}) {
  const summary = (from = "2026-01-01", to = today) =>
    scalar("select public.dashboard_summary($1,$2)", [from, to]);
  const page = (filters = {}) =>
    scalar("select public.ledger_page($1,$2,$3,$4,$5,$6,$7,$8)", [
      filters.limit ?? 25,
      filters.cursor ?? null,
      filters.accountId ?? null,
      filters.type ?? "all",
      filters.category ?? null,
      filters.from ?? null,
      filters.to ?? null,
      filters.search ?? "",
    ]);
  await test("FIN-05 archived accounts remain in wealth and period scope", async () => {
    const f = await fixture();
    await tr(f, 100, { fee: 5 });
    await account({ is_active: false }, f.b, "update");
    const s = await summary();
    assert.equal(Number(s.total_money), 995);
    assert.equal(Number(s.ending_money), 995);
    assert.equal(Number(s.reconciliation_gap), 0);
    assert.equal(Number(s.income), 0);
    assert.equal(Number(s.spending), 0);
    assert.equal(Number(s.fees), 5);
    await account({ is_active: false }, f.a, "update");
    assert.equal(Number((await summary()).total_money), 995);
  });
  await test("FIN-06 independent endpoints, opening additions and adjustments reconcile", async () => {
    const f = await fixture();
    await tx(f, "income", 200, { fee: 2 });
    await tx(f, "expense", 100, { fee: 3 });
    await entry("adjustment", {
      accountId: f.a,
      amount: -10,
      date: today,
      description: "Counted balance correction",
    });
    const s = await summary();
    assert.equal(Number(s.starting_money), 0);
    assert.equal(Number(s.opening_additions), 1000);
    assert.equal(Number(s.operating_change), 95);
    assert.equal(Number(s.adjustments), -10);
    assert.equal(Number(s.ending_money), 1085);
    assert.equal(Number(s.reconciliation_gap), 0);
    assert.equal(Number(s.ending_money), Number(s.starting_money) + Number(s.net_change));
    const historical = await summary("2025-01-01", "2025-12-31");
    assert.equal(Number(historical.ending_money), 0);
    assert.equal(Number(historical.total_money), 1085);
  });
  await test("FIN-06 injected endpoint disagreement produces nonzero gap", async () => {
    const f = await fixture();
    await owner();
    await q(
      `CREATE OR REPLACE VIEW public.account_movements WITH(security_invoker=true) AS SELECT user_id,id account_id,id entry_id,'opening'::text kind,opening_date effective_date,0::numeric delta FROM public.accounts`,
    );
    await role(f.u);
    assert.equal(Number((await summary()).reconciliation_gap), -1000);
  });
  await test("FIN-08 opening effective dates exclude pre-opening wealth", async () => {
    const f = await fixture(0);
    await account({ initial_balance: 1000, opening_date: today }, f.a, "update");
    const s = await summary("2026-01-01", "2026-01-31");
    assert.equal(Number(s.starting_money), 0);
    assert.equal(Number(s.ending_money), 0);
    assert.equal(Number(s.opening_additions), 0);
  });
  await test("SEC-02 read RPCs reject inactive pending and missing profiles", async () => {
    const f = await fixture();
    for (const status of ["inactive", "pending"]) {
      await provision(f.u, status);
      await rejects(() => summary(), /Active access/);
      await rejects(() => page(), /Active access/);
    }
    await owner();
    await q("delete from public.profiles where user_id=$1", [f.u]);
    await role(f.u);
    await rejects(() => summary(), /Active access/);
    await rejects(() => page(), /Active access/);
  });
  await test("APP-05 cursor history covers all rows without duplicates including same timestamps", async () => {
    const f = await fixture();
    for (let i = 0; i < 58; i++) await tx(f, "income", 1, { description: `Record ${i}` });
    await tr(f, 1, { description: "Cash movement" });
    const ids = [];
    let cursor = null;
    do {
      const p = await page({ limit: 7, cursor });
      ids.push(...p.entries.map((e) => e.id));
      cursor = p.next_cursor;
    } while (cursor);
    assert.equal(ids.length, 59);
    assert.equal(new Set(ids).size, 59);
    const p = await page({ search: "Record 57", limit: 1 });
    assert.equal(p.entries.length, 1);
    assert.equal(p.entries[0].description, "Record 57");
    assert.equal((await page({ type: "withdrawal" })).entries.length, 1);
    assert.equal((await page({ category: f.incomeCat, search: "Record 57" })).entries.length, 1);
    assert.equal((await page({ accountId: f.b })).entries.length, 1);
    assert.equal((await page({ accountId: f.other })).entries.length, 0);
  });
  await test("APP-08 cash classification stays stable after attempted type rewrite", async () => {
    const f = await fixture();
    await tr(f, 10);
    assert.equal(Number((await summary()).cash_out), 10);
    await rejects(() => account({ type: "bank" }, f.b, "update"), /locked/);
    assert.equal((await page({ type: "withdrawal" })).entries[0].flavor, "withdrawal");
  });
  await test("Historical edits, fees and ledger updates keep totals consistent", async () => {
    const f = await fixture();
    const id = await tx(f, "expense", 10, { fee: 2, date: "2026-02-01" });
    await entry(
      "transaction",
      {
        accountId: f.a,
        type: "expense",
        amount: 20,
        fee: 1,
        categoryId: f.cat,
        date: "2026-03-01",
        description: "Corrected date",
      },
      id,
      "update",
    );
    assert.equal(Number((await summary("2026-02-01", "2026-02-28")).spending), 0);
    assert.equal(Number((await summary("2026-03-01", "2026-03-31")).spending), 20);
    assert.equal(Number((await summary()).reconciliation_gap), 0);
    await entry("transaction", {}, id, "delete");
    assert.equal(Number((await summary()).total_money), 1000);
  });
  await test("Read RPC parameter validation and row isolation", async () => {
    const f = await fixture();
    await rejects(() => page({ limit: 1001 }), /filters/);
    await rejects(() => page({ cursor: { id: randomUUID() } }), /cursor/);
    await rejects(() => summary(today, "2000-01-01"), /range/);
    const s = await summary();
    assert.equal(Number(s.total_money), 1000);
    assert.equal(
      s.spending_by_category.some((x) => x.name === "Private category"),
      false,
    );
  });
}
