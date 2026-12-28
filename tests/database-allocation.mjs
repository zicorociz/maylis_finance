import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
/** Money allocation and readiness inputs. PGlite proves the SQL contract only; it is not
 * proof of hosted Supabase or native multi-session behaviour. */
export async function allocationTests({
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
  rejects,
  today,
}) {
  const snapshot = async () => scalar("select public.money_health_snapshot()");
  const purpose = (id, value) => q("select public.set_account_purpose($1,$2)", [id, value]);
  const save = (payload) => q("select public.save_money_profile($1)", [JSON.stringify(payload)]);
  const day = async (monthsBack, offset = 0) =>
    scalar(
      "select (date_trunc('month',public.book_today()::timestamp)-make_interval(months=>$1::int)+make_interval(days=>$2::int))::date::text",
      [monthsBack, offset],
    );
  const num = (v) => Number(v);
  const bucketSum = (s) => Object.values(s.balances).reduce((sum, v) => sum + num(v), 0);
  const events = async (u, operation) => {
    await owner();
    const n = num(
      await scalar(
        "select count(*) from private.financial_events where user_id=$1 and operation=$2",
        [u, operation],
      ),
    );
    await role(u);
    return n;
  };

  await test("MA-01 monthly figures match dashboard_summary and exclude transfer principal", async () => {
    const f = await fixture(10_000_000);
    const from = await day(1),
      mid = await day(1, 9),
      to = await day(0, -1);
    await tx(f, "income", 8_000_000, { date: mid });
    await tx(f, "expense", 1_000_000, { date: mid, fee: 2500 });
    await tx(f, "fee", 15_000, { date: mid });
    await tx(f, "interest", 10_000, { date: mid, tax: 2000 });
    await tr(f, 500_000, { date: mid, fee: 6500, feeKind: "bi_fast" });
    await entry("adjustment", {
      accountId: f.a,
      amount: -30_000,
      date: mid,
      description: "Selisih saldo",
    });
    const s = await snapshot();
    assert.equal(s.months.length, 3);
    const last = s.months[2];
    assert.equal(last.month, from);
    assert.equal(num(last.outflow), 1_024_000);
    assert.equal(num(last.income), 8_008_000);
    assert.equal(last.expense_entries, 1);
    assert.equal(num(last.negative_adjustments), 30_000);
    const d = await scalar("select public.dashboard_summary($1,$2)", [from, to]);
    assert.equal(num(last.outflow), num(d.spending) + num(d.fees));
    assert.equal(num(last.income), num(d.income) + num(d.interest) - num(d.interest_tax));
    assert.equal(num(d.reconciliation_gap), 0);
    assert.equal(s.first_entry_date, mid);
    assert.equal(num(s.current_month.outflow), 0);
  });

  await test("MA-02 months split on the Jakarta calendar boundary", async () => {
    const f = await fixture(10_000_000);
    await tx(f, "expense", 100, { date: await day(0, -1) });
    await tx(f, "expense", 200, { date: await day(0) });
    const s = await snapshot();
    assert.equal(num(s.months[2].outflow), 100);
    assert.equal(num(s.current_month.outflow), 200);
    assert.equal(s.current_month.month, await day(0));
    assert.equal(s.as_of, today);
  });

  await test("MA-03 purposes regroup real balances without changing wealth or the ledger", async () => {
    const f = await fixture(10_000_000);
    await tr(f, 3_000_000);
    const before = await q(
      "select account_id,balance::text from public.account_balances order by account_id",
    );
    let s = await snapshot();
    assert.equal(num(s.balances.auto), 10_000_000);
    await purpose(f.b, "darurat");
    s = await snapshot();
    assert.equal(num(s.balances.auto), 7_000_000);
    assert.equal(num(s.balances.darurat), 3_000_000);
    assert.equal(bucketSum(s), num(s.total_money));
    assert.equal(s.purposes[f.b], "darurat");
    assert.deepEqual(
      await q("select account_id,balance::text from public.account_balances order by account_id"),
      before,
    );
    const d = await scalar("select public.dashboard_summary($1,$2)", [await day(0), today]);
    assert.equal(num(d.reconciliation_gap), 0);
    await q("select public.manage_account('update',$1,$2,null)", [
      JSON.stringify({ is_active: false }),
      f.b,
    ]);
    s = await snapshot();
    assert.equal(num(s.archived_money), 3_000_000);
    assert.equal(num(s.total_money), 10_000_000);
    await purpose(f.b, null);
    assert.deepEqual((await snapshot()).purposes, {});
  });

  await test("MA-04 invested this month is the net principal moved into investment accounts", async () => {
    const f = await fixture(10_000_000);
    await tr(f, 1_000_000);
    assert.equal(num((await snapshot()).current_month.invested), 0);
    await purpose(f.b, "investasi");
    let s = await snapshot();
    assert.equal(num(s.current_month.invested), 1_000_000);
    assert.equal(num(s.balances.investasi), 1_000_000);
    assert.equal(num(s.current_month.outflow), 0);
    await tr(f, 400_000, { fromAccountId: f.b, toAccountId: f.a });
    assert.equal(num((await snapshot()).current_month.invested), 600_000);
  });

  await test("MA-05 automatic admin fees are outflow but not member activity", async () => {
    const f = await fixture(10_000_000);
    await q("select public.manage_fee_schedule('create',$1,null,$2)", [
      JSON.stringify({ accountId: f.a, amount: "15000", dayOfMonth: 1, startThisMonth: true }),
      randomUUID(),
    ]);
    await q("select public.post_due_fees()");
    const s = await snapshot();
    assert.equal(num(s.current_month.outflow), 15_000);
    assert.equal(s.first_entry_date, null);
    assert.equal(s.last_activity_date, null);
  });

  await test("MA-06 settings are partial, validated, audited and replay-safe", async () => {
    const f = await fixture();
    assert.equal((await snapshot()).profile, null);
    await save({ dependents_profile: "family", manual_monthly_expense: "4500000.50" });
    await save({ has_high_interest_debt: false });
    await save({ has_high_interest_debt: false });
    let p = (await snapshot()).profile;
    assert.equal(p.dependents_profile, "family");
    assert.equal(num(p.manual_monthly_expense), 4_500_000.5);
    assert.equal(p.has_high_interest_debt, false);
    assert.equal(await events(f.u, "save_money_profile"), 2);
    await save({ manual_monthly_expense: null, custom_multiplier: 12 });
    p = (await snapshot()).profile;
    assert.equal(p.manual_monthly_expense, null);
    assert.equal(p.custom_multiplier, 12);
    assert.equal(p.dependents_profile, "family");
    for (const bad of [
      { unknown: 1 },
      { manual_monthly_expense: "-1" },
      { manual_monthly_expense: "0" },
      { manual_monthly_expense: "1.005" },
      { manual_monthly_expense: "NaN" },
      { manual_monthly_expense: 100 },
      { has_high_interest_debt: "no" },
      { custom_multiplier: 5 },
      { dependents_profile: "rich" },
      [],
    ])
      await rejects(() => save(bad), /MAYLIS:/);
    await rejects(() => q("update public.money_profiles set custom_multiplier=3"), /permission/);
    await rejects(
      () =>
        q(
          "insert into public.account_purposes(user_id,account_id,purpose) values($1,$2,'darurat')",
          [f.u, f.a],
        ),
      /permission/,
    );
    await purpose(f.a, "darurat");
    await purpose(f.a, "darurat");
    assert.equal(await events(f.u, "set_account_purpose"), 1);
    await rejects(() => purpose(f.a, "holiday"), /Invalid account purpose/);
  });

  await test("MA-07 Free keeps the safety settings; customisation is Pro on the server", async () => {
    const u = randomUUID();
    await owner();
    await q("insert into auth.users(id,email) values($1,$2)", [u, `ma-${u}@example.invalid`]);
    await provision(u, "active", "free");
    const a = await account({
      name: "Only",
      type: "bank",
      initial_balance: 100,
      opening_date: "2026-01-01",
    });
    await save({
      dependents_profile: "single",
      manual_monthly_expense: "100",
      has_high_interest_debt: true,
    });
    for (const payload of [
      { custom_multiplier: 3 },
      { manual_ef_target: "100" },
      { risk_profile: "moderate" },
      { horizon: "lt1" },
    ])
      await rejects(() => save(payload), /Lifetime Pro/);
    await save({ custom_multiplier: null });
    await rejects(() => purpose(a, "darurat"), /Lifetime Pro/);
    await purpose(a, null);
    assert.equal((await snapshot()).account_count, 1);
  });

  await test("MA-08 members cannot read or tag each other's money", async () => {
    const f = await fixture();
    await purpose(f.a, "darurat");
    await save({ dependents_profile: "single" });
    await rejects(() => purpose(f.other, "darurat"), /Account not found/);
    await role(f.v);
    assert.equal((await q("select * from public.account_purposes")).length, 0);
    assert.equal((await q("select * from public.money_profiles")).length, 0);
    const s = await snapshot();
    assert.equal(num(s.total_money), 1000);
    assert.equal(s.profile, null);
  });

  await test("MA-09 pending members and anonymous callers are rejected", async () => {
    const f = await fixture();
    await owner();
    for (const fn of [
      "public.money_health_snapshot()",
      "public.save_money_profile(jsonb)",
      "public.set_account_purpose(uuid,text)",
    ])
      assert.equal(await scalar("select has_function_privilege('anon',$1,'EXECUTE')", [fn]), false);
    await provision(f.u, "pending", "keep");
    await rejects(() => snapshot(), /Active access is required/);
    await rejects(() => save({ dependents_profile: "single" }), /access is not active/);
    await rejects(() => purpose(f.a, null), /access is not active/);
  });

  await test("MA-10 deleting an unused account removes its purpose", async () => {
    const f = await fixture();
    await purpose(f.b, "tabungan");
    await q("select public.manage_account('delete','{}',$1,null)", [f.b]);
    assert.equal((await q("select * from public.account_purposes")).length, 0);
  });
}
