import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
/** Step 2 contract: reconciliation against the real m-banking balance and the
 * bank-cost leak report. PGlite proves the SQL contract only; it is not proof of
 * hosted Supabase or native multi-session behaviour. */
export async function reconciliationTests({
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
  const thisMonth = today.slice(0, 8) + "01";
  const addMonths = (first, n) => {
    const d = new Date(first + "T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() + n);
    return d.toISOString().slice(0, 10);
  };
  const daysIn = (first) =>
    new Date(Date.parse(addMonths(first, 1) + "T00:00:00Z") - 86400000).getUTCDate();
  const reconcile = (f, statement, extra = {}) =>
    scalar("select public.reconcile_account($1,$2,$3,$4,$5,$6)", [
      extra.account ?? f.a,
      extra.date ?? today,
      statement,
      extra.note ?? null,
      "request" in extra ? extra.request : randomUUID(),
      extra.expected ?? null,
    ]);
  const count = async (sql, p = []) => Number(await scalar(sql, p));
  const summary = () => scalar("select public.dashboard_summary($1,$2)", ["2026-01-01", today]);
  const report = (from = "2026-01-01", through = today, acct = null) =>
    scalar("select public.fee_leak_report($1,$2,$3)", [from, through, acct]);

  await test("RECON-01 a positive gap books one dated correction; the dashboard still reconciles", async () => {
    const f = await fixture(1000);
    await tx(f, "expense", 100);
    assert.equal(await balance(f.a), 900);
    const r = await reconcile(f, "950.00", { note: "Cek m-banking" });
    assert.equal(r.delta, "50.00");
    assert.equal(r.computedBalance, "900.00");
    assert.equal(r.statementBalance, "950.00");
    assert.ok(r.adjustmentId);
    assert.equal(await balance(f.a), 950);
    const adj = (
      await q(
        "select amount::text,transaction_date::text d,description from public.balance_adjustments where id=$1",
        [r.adjustmentId],
      )
    )[0];
    assert.equal(adj.amount, "50.00");
    assert.equal(adj.d, today);
    assert.match(adj.description, /Cek m-banking/);
    const d = await summary();
    assert.equal(Number(d.adjustments), 50);
    assert.equal(Number(d.reconciliation_gap), 0);
    assert.equal(Number(d.income), 0);
    assert.equal(Number(d.spending), 100);
  });

  await test("RECON-02 a negative gap books a negative correction and never goes below zero", async () => {
    const f = await fixture(1000);
    const r = await reconcile(f, "900");
    assert.equal(r.delta, "-100.00");
    assert.equal(await balance(f.a), 900);
    const zero = await reconcile(f, "0");
    assert.equal(zero.delta, "-900.00");
    assert.equal(await balance(f.a), 0);
  });

  await test("RECON-03 an exact match is recorded as history without a correction", async () => {
    const f = await fixture(1000);
    const r = await reconcile(f, "1000");
    assert.equal(r.delta, "0.00");
    assert.equal(r.adjustmentId, null);
    assert.equal(
      await count("select count(*) from public.balance_adjustments where account_id=$1", [f.a]),
      0,
    );
    assert.equal(
      await count("select count(*) from public.account_reconciliations where account_id=$1", [f.a]),
      1,
    );
    assert.equal(
      await scalar("select history_locked from public.accounts where id=$1", [f.a]),
      true,
    );
    assert.equal(await balance(f.a), 1000);
  });

  await test("RECON-04 request replay returns the same result; changed details conflict", async () => {
    const f = await fixture(1000),
      request = randomUUID();
    const first = await reconcile(f, "1050", { request, note: "sama" });
    const again = await reconcile(f, "1050", { request, note: "sama" });
    assert.deepEqual(again, first);
    assert.equal(await balance(f.a), 1050);
    assert.equal(
      await count("select count(*) from public.account_reconciliations where account_id=$1", [f.a]),
      1,
    );
    assert.equal(
      await count("select count(*) from public.balance_adjustments where account_id=$1", [f.a]),
      1,
    );
    await rejects(() => reconcile(f, "1060", { request, note: "sama" }), /different details/);
    await rejects(() => reconcile(f, "1050", { request, note: "beda" }), /different details/);
    await rejects(() => reconcile(f, "1050", { request: null }), /request ID/);
  });

  await test("RECON-05 invalid figures, dates and accounts are rejected without side effects", async () => {
    const f = await fixture(1000);
    for (const bad of ["-1", "1.001", "NaN", "Infinity", "1000000000000", null])
      await rejects(() => reconcile(f, bad), /valid amount/);
    await rejects(() => reconcile(f, "10", { date: "2099-01-01" }), /Future|booked date/);
    await rejects(() => reconcile(f, "10", { date: "2025-12-31" }), /before.*opening/);
    await rejects(() => reconcile(f, "10", { account: f.other }), /Account not found/);
    await rejects(() => reconcile(f, "10", { account: randomUUID() }), /Account not found/);
    await rejects(() => reconcile(f, "10", { note: "x".repeat(201) }), /under 200/);
    await account({ is_active: false }, f.b, "update");
    await rejects(() => reconcile(f, "10", { account: f.b }), /Restore this account/);
    assert.equal(await count("select count(*) from public.account_reconciliations"), 0);
    assert.equal(await count("select count(*) from public.balance_adjustments"), 0);
    assert.equal(await balance(f.a), 1000);
  });

  await test("RECON-06 a past date is checked against every later booked day", async () => {
    const f = await fixture(100);
    await tx(f, "expense", 80);
    await rejects(() => reconcile(f, "50", { date: "2026-01-02" }), /negative/);
    assert.equal(await count("select count(*) from public.account_reconciliations"), 0);
    assert.equal(await balance(f.a), 20);
    const ok = await reconcile(f, "150", { date: "2026-01-02" });
    assert.equal(ok.delta, "50.00");
    assert.equal(await balance(f.a), 70);
    const adjustmentDate = await scalar(
      "select transaction_date::text from public.balance_adjustments where id=$1",
      [ok.adjustmentId],
    );
    assert.equal(adjustmentDate, "2026-01-02");
  });

  await test("RECON-07 a stale preview is rejected instead of applied", async () => {
    const f = await fixture(1000);
    await rejects(() => reconcile(f, "900", { expected: "999.00" }), /changed since/);
    assert.equal(await count("select count(*) from public.account_reconciliations"), 0);
    const ok = await reconcile(f, "900", { expected: "1000.00" });
    assert.equal(ok.delta, "-100.00");
    await tx(f, "income", 5);
    await rejects(() => reconcile(f, "900", { expected: "900.00" }), /changed since|valid/);
  });

  await test("RECON-08 reconciliation history is private, append-only and RPC-only", async () => {
    const f = await fixture(1000);
    const r = await reconcile(f, "1010");
    await role(f.v);
    assert.equal(await count("select count(*) from public.account_reconciliations"), 0);
    assert.equal(
      await count("select count(*) from public.account_reconciliation_status where account_id=$1", [
        f.a,
      ]),
      0,
    );
    await rejects(() => reconcile(f, "10", { account: f.a }), /Account not found/);
    await role(f.u);
    assert.equal(await count("select count(*) from public.account_reconciliations"), 1);
    await rejects(
      () =>
        q(
          "insert into public.account_reconciliations(user_id,account_id,reconciled_date,statement_balance,computed_balance,delta) values($1,$2,$3,1,1,0)",
          [f.u, f.a, today],
        ),
      /permission denied/,
    );
    await rejects(
      () => q("update public.account_reconciliations set delta=0 where id=$1", [r.id]),
      /permission denied/,
    );
    await rejects(
      () => q("delete from public.account_reconciliations where id=$1", [r.id]),
      /permission denied/,
    );
    await rejects(() => account({}, f.a, "delete"), /history|locked|reference|violates/i);
    await owner();
    for (const apiRole of ["anon", "authenticated", "service_role"])
      for (const op of ["INSERT", "UPDATE", "DELETE", "TRUNCATE"])
        assert.equal(
          await scalar("select has_table_privilege($1,'public.account_reconciliations',$2)", [
            apiRole,
            op,
          ]),
          false,
          `${apiRole}.${op}`,
        );
    assert.equal(
      await scalar(
        "select has_table_privilege('anon','public.account_reconciliation_status','SELECT')",
      ),
      false,
    );
    assert.equal(
      await scalar(
        "select 'security_invoker=true'=ANY(reloptions) from pg_class where oid='public.account_reconciliation_status'::regclass",
      ),
      true,
    );
    for (const fn of [
      "public.reconcile_account(uuid,date,numeric,text,uuid,numeric)",
      "public.account_balance_as_of(uuid,date)",
      "public.fee_leak_report(date,date,uuid)",
    ]) {
      assert.equal(
        await scalar("select has_function_privilege('anon',$1,'EXECUTE')", [fn]),
        false,
        fn,
      );
      assert.equal(
        await scalar("select has_function_privilege('authenticated',$1,'EXECUTE')", [fn]),
        true,
        fn,
      );
    }
    await role(f.u);
  });

  await test("RECON-09 members without active access cannot reconcile or read reports", async () => {
    const f = await fixture(1000);
    await provision(f.u, "inactive");
    await rejects(() => reconcile(f, "1"), /access is not active/);
    await rejects(() => report(), /Active access/);
    await rejects(
      () => scalar("select public.account_balance_as_of($1,$2)", [f.a, today]),
      /Active access/,
    );
    assert.equal(await count("select count(*) from public.account_reconciliations"), 0);
  });

  await test("RECON-10 the latest check feeds the badge and flags drift after an older entry changes", async () => {
    const f = await fixture(1000);
    const blank = (
      await q("select * from public.account_reconciliation_status where account_id=$1", [f.a])
    )[0];
    assert.equal(blank.last_reconciled_date, null);
    assert.equal(blank.reconciliation_count, 0);
    assert.equal(blank.balance_drifted, false);
    await reconcile(f, "1000", { date: "2026-02-01" });
    await reconcile(f, "1200", { date: today });
    const status = (
      await q(
        "select last_reconciled_date::text d,last_statement_balance::text s,last_delta::text delta,reconciliation_count c,balance_drifted drift from public.account_reconciliation_status where account_id=$1",
        [f.a],
      )
    )[0];
    assert.equal(status.d, today);
    assert.equal(status.s, "1200.00");
    assert.equal(status.delta, "200.00");
    assert.equal(status.c, 2);
    assert.equal(status.drift, false);
    await tx(f, "income", 30, { date: "2026-03-01" });
    const drifted = (
      await q(
        "select balance_drifted from public.account_reconciliation_status where account_id=$1",
        [f.a],
      )
    )[0];
    assert.equal(drifted.balance_drifted, true);
  });

  await test("RECON-11 the server-side preview matches what reconcile applies", async () => {
    const f = await fixture(1000);
    await tx(f, "expense", 100);
    const preview = await scalar("select public.account_balance_as_of($1,$2)", [f.a, today]);
    assert.equal(preview, "900.00");
    assert.equal(
      await scalar("select public.account_balance_as_of($1,$2)", [f.a, "2026-01-01"]),
      "1000.00",
    );
    await rejects(
      () => scalar("select public.account_balance_as_of($1,$2)", [f.a, "2099-01-01"]),
      /booked date|Future/,
    );
    await rejects(
      () => scalar("select public.account_balance_as_of($1,$2)", [f.other, today]),
      /Account not found/,
    );
    const r = await reconcile(f, "910", { expected: preview });
    assert.equal(r.computedBalance, preview);
  });

  await test("RECON-12 every reconciliation is audited and appears as a correction in history", async () => {
    const f = await fixture(1000);
    const r = await reconcile(f, "1100", { note: "m-banking" });
    await owner();
    const events = await q(
      "select operation,after_state from private.financial_events where resource_id=$1",
      [r.id],
    );
    assert.equal(events.length, 1);
    assert.equal(events[0].operation, "reconcile_account");
    assert.equal(events[0].after_state.delta, 100);
    await role(f.u);
    const page = await scalar("select public.ledger_page(25,NULL,$1,'adjustment')", [f.a]);
    assert.equal(page.entries.length, 1);
    assert.equal(page.entries[0].amount, "100.00");
  });

  await test("LEAK-01 the report total equals the dashboard fees and splits by bank and channel", async () => {
    const f = await fixture(100000);
    await tx(f, "fee", 5000);
    await tx(f, "expense", 100, { fee: 1000 });
    await tr(f, 200, { fee: 2500, feeKind: "bi_fast" });
    await tr(f, 200, { fee: 6500, feeKind: "online" });
    await tr(f, 50, { fee: 300, feeKind: "atm", feeAccountId: f.b });
    const d = await summary();
    const r = await report();
    assert.equal(Number(r.total), Number(d.fees));
    assert.equal(Number(r.total), 5000 + 1000 + 2500 + 6500 + 300);
    const bankSum = r.by_bank.reduce((s, b) => s + Number(b.total), 0);
    const kindSum = r.by_kind.reduce((s, k) => s + Number(k.total), 0);
    assert.equal(bankSum, Number(r.total));
    assert.equal(kindSum, Number(r.total));
    const bank = r.by_bank.find((b) => b.bank === "Bank");
    const cash = r.by_bank.find((b) => b.bank === "Cash");
    assert.equal(Number(bank.total), 5000 + 1000 + 2500 + 6500);
    assert.equal(Number(cash.total), 300);
    assert.equal(cash.by_kind.atm, "300.00");
    assert.equal(bank.by_kind.admin, "5000.00");
    assert.equal(bank.by_kind.transaction, "1000.00");
    assert.equal(bank.by_kind.bi_fast, "2500.00");
    assert.equal(r.by_bank[0].bank, "Bank");
    for (const b of r.by_bank) assert.ok(Number.isInteger(b.share_bp));
    assert.equal(r.by_bank[0].share_bp, Math.round((Number(bank.total) * 10000) / Number(r.total)));
  });

  await test("LEAK-02 withholding tax on interest is reported apart and never a bank cost", async () => {
    const f = await fixture(1000);
    await tx(f, "interest", 100, { tax: 20 });
    const r = await report();
    assert.equal(Number(r.total), 0);
    assert.equal(Number(r.interest_tax), 20);
    assert.deepEqual(r.by_bank, []);
    assert.deepEqual(r.by_kind, []);
    assert.equal(r.projection.annual, "0.00");
    const d = await summary();
    assert.equal(Number(d.fees), 0);
    assert.equal(Number(d.interest_tax), 20);
  });

  await test("LEAK-03 archived accounts and an account filter behave as the contract requires", async () => {
    const f = await fixture(10000);
    await tx(f, "fee", 100);
    await tr(f, 10, { fee: 7, feeKind: "other" });
    await account({ is_active: false }, f.b, "update");
    const all = await report();
    assert.equal(Number(all.total), 107);
    const only = await report("2026-01-01", today, f.a);
    assert.equal(Number(only.total), 107);
    const cash = await report("2026-01-01", today, f.b);
    assert.equal(Number(cash.total), 0);
    assert.equal(only.account_id, f.a);
    await rejects(() => report("2026-01-01", today, f.other), /Account not found/);
    await role(f.v);
    assert.equal(Number((await report()).total), 0);
    await role(f.u);
  });

  await test("LEAK-04 institution names group accounts; a missing name falls back to the account name", async () => {
    const f = await fixture(1000);
    await owner();
    await role(f.u);
    const bca2 = await account({
      name: "BCA Tabungan",
      institution_name: "BCA",
      type: "bank",
      initial_balance: 500,
      opening_date: "2026-01-01",
    });
    const bca1 = await account({
      name: "BCA Harian",
      institution_name: " bca ",
      type: "bank",
      initial_balance: 500,
      opening_date: "2026-01-01",
    });
    const base = { type: "fee", amount: 10, fee: 0, date: today, categoryId: null };
    await entry("transaction", { ...base, accountId: bca1 });
    await entry("transaction", { ...base, accountId: bca2, amount: 15 });
    await entry("transaction", { ...base, accountId: f.a, amount: 1 });
    const r = await report();
    const grouped = r.by_bank.find((b) => b.bank.toLowerCase().trim() === "bca");
    assert.equal(Number(grouped.total), 25);
    assert.equal(grouped.account_ids.length, 2);
    assert.ok(r.by_bank.find((b) => b.bank === "Bank"));
  });

  await test("LEAK-05 the projection averages complete months and respects the report window", async () => {
    const f = await fixture(100000);
    for (const [k, amount] of [
      [-3, 100],
      [-2, 200],
      [-1, 300],
    ])
      await tx(f, "fee", amount, { date: addMonths(thisMonth, k) });
    await tx(f, "fee", 40, { date: thisMonth });
    const r = await report(thisMonth, today);
    assert.equal(Number(r.total), 40);
    assert.equal(r.projection.basis, "average_3m");
    assert.equal(r.projection.months_used, 3);
    assert.equal(r.projection.monthly, "200.00");
    assert.equal(r.projection.annual, "2400.00");
    const wide = await report("2026-01-01", today);
    assert.equal(Number(wide.total), 640);
    assert.equal(wide.projection.annual, "2400.00");
    const two = await report(thisMonth, today, f.b);
    assert.equal(Number(two.total), 0);
  });

  await test("LEAK-06 a brand-new account projects from the month so far and says so", async () => {
    const f = await fixture(0);
    await owner();
    await role(f.u);
    const fresh = await account({
      name: "Baru",
      type: "bank",
      initial_balance: 100000,
      opening_date: today,
    });
    await entry("transaction", {
      accountId: fresh,
      type: "fee",
      amount: 10,
      fee: 0,
      date: today,
      categoryId: null,
    });
    const r = await report(thisMonth, today, fresh);
    assert.equal(r.projection.basis, "month_to_date");
    assert.equal(r.projection.months_used, 0);
    const expected = (10 * daysIn(thisMonth)) / Number(today.slice(8));
    assert.ok(Math.abs(Number(r.projection.monthly) - expected) < 0.01);
    assert.ok(Math.abs(Number(r.projection.annual) - expected * 12) < 0.13);
  });

  await test("LEAK-07 an opening month never counts as a complete month", async () => {
    const f = await fixture(100000);
    await owner();
    await role(f.u);
    const lastMonth = addMonths(thisMonth, -1);
    const mid = await account({
      name: "Tengah",
      type: "bank",
      initial_balance: 100000,
      opening_date: lastMonth.slice(0, 8) + "15",
    });
    await entry("transaction", {
      accountId: mid,
      type: "fee",
      amount: 50,
      fee: 0,
      date: lastMonth.slice(0, 8) + "20",
      categoryId: null,
    });
    const r = await report(thisMonth, today, mid);
    assert.equal(r.projection.basis, "month_to_date");
    assert.equal(Number(r.total), 0);
  });

  await test("LEAK-08 invalid ranges and missing arguments are rejected", async () => {
    await fixture();
    await rejects(() => report("2099-01-01", "2099-02-01"), /valid date range/);
    await rejects(() => report(null, today), /valid date range/);
    await rejects(() => report("2026-01-01", null), /valid date range/);
    await rejects(() => report("1800-01-01", today), /valid date range/);
    const capped = await report("2026-01-01", "2099-01-01");
    assert.equal(capped.to, today);
  });
}
