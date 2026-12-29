import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
/** Virtual pockets. PGlite proves the SQL contract only; it is not proof of hosted Supabase
 * or native multi-session behaviour. */
export async function pocketTests({
  test,
  fixture,
  q,
  scalar,
  role,
  owner,
  provision,
  account,
  tx,
  tr,
  rejects,
}) {
  const num = Number;
  const summary = () => scalar("select public.pocket_summary()");
  /** The four pockets as the app derives them from the summary. */
  const pockets = async () => {
    const s = await summary();
    const raw = num(s.total_money) - num(s.emergency) - num(s.savings);
    const monthly = Math.max(raw, 0);
    return {
      total: num(s.total_money),
      emergency: num(s.emergency),
      savings: num(s.savings),
      monthly,
      short: Math.max(-raw, 0),
      daily: Math.floor(monthly / s.days_left),
    };
  };
  const set = async (emergency, savings, extra = {}) => {
    const s = await summary();
    return scalar("select public.set_pockets($1,$2,$3,$4,$5)", [
      emergency,
      savings,
      extra.e ?? s.emergency,
      extra.s ?? s.savings,
      extra.id === undefined ? randomUUID() : extra.id,
    ]);
  };
  const spend = (f, amount, pocket, extra = {}) => tx(f, "expense", amount, { pocket, ...extra });
  const update = (f, id, payload) =>
    q("select public.mutate_entry('transaction','update',$1,$2,null)", [
      JSON.stringify({ accountId: f.a, categoryId: f.cat, fee: 0, ...payload }),
      id,
    ]);
  const remove = (id) => q("select public.mutate_entry('transaction','delete','{}',$1,null)", [id]);
  const gap = async () => {
    const d = await scalar("select public.dashboard_summary('2026-01-01',public.book_today())");
    return num(d.reconciliation_gap);
  };
  const today = () => scalar("select public.book_today()::text");
  const ready = async () => {
    const f = await fixture(10_000_000);
    await set(5_000_000, 3_000_000);
    return f;
  };

  await test("PK-01 the approved example: monthly, savings and emergency as the paying pocket", async () => {
    const f = await ready();
    const days = (await summary()).days_left;
    const base = { total: 10_000_000, emergency: 5_000_000, savings: 3_000_000, short: 0 };
    assert.deepEqual(await pockets(), {
      ...base,
      monthly: 2_000_000,
      daily: Math.floor(2_000_000 / days),
    });
    for (const [pocket, changed] of [
      ["bulanan", { monthly: 1_200_000 }],
      ["tabungan", { savings: 2_200_000 }],
      ["darurat", { emergency: 4_200_000 }],
    ]) {
      const id = await spend(f, 800_000, pocket);
      const expected = { ...base, monthly: 2_000_000, total: 9_200_000, ...changed };
      assert.deepEqual(await pockets(), {
        ...expected,
        daily: Math.floor(expected.monthly / days),
      });
      assert.equal(await gap(), 0);
      await remove(id);
      assert.equal((await pockets()).total, 10_000_000);
    }
    assert.deepEqual((await pockets()).savings, 3_000_000);
  });

  await test("PK-02 setting pockets moves no bank money and is audited, idempotent and append-only", async () => {
    const f = await fixture(1000);
    const before = await q(
      "select account_id,balance::text from public.account_balances order by 1",
    );
    assert.equal((await summary()).configured, false);
    const id = randomUUID();
    const first = await set(600.25, 300, { e: 0, s: 0, id });
    assert.equal(await set(600.25, 300, { e: 0, s: 0, id }), first);
    await rejects(() => set(1, 1, { e: 0, s: 0, id }), /already used/);
    await rejects(() => set(1, 1, { id: null }), /request ID/);
    assert.equal((await q("select * from public.pocket_moves")).length, 2);
    assert.deepEqual(
      await q("select account_id,balance::text from public.account_balances order by 1"),
      before,
    );
    assert.equal(await gap(), 0);
    await set(100, 300);
    assert.equal((await pockets()).emergency, 100);
    assert.equal((await q("select * from public.pocket_moves")).length, 3);
    await rejects(() => q("update public.pocket_moves set amount=1"), /permission/);
    await rejects(() => q("delete from public.pocket_moves"), /permission/);
    await rejects(
      () =>
        q("insert into public.pocket_moves(user_id,pocket,amount) values($1,'tabungan',1)", [f.u]),
      /permission/,
    );
    await owner();
    assert.equal(
      num(
        await scalar(
          "select count(*) from private.financial_events where user_id=$1 and operation='set_pockets'",
          [f.u],
        ),
      ),
      2,
    );
  });

  await test("PK-03 setting aside more than the total, bad amounts and stale screens are rejected", async () => {
    await fixture(1000);
    await rejects(() => set(600, 400.01), /more than your total money/);
    await rejects(() => set(-1, 0), /MAYLIS:/);
    await rejects(() => set(1.005, 0), /MAYLIS:/);
    await rejects(() => set("NaN", 0), /MAYLIS:/);
    await rejects(() => set(null, 0), /MAYLIS:/);
    await set(600, 400);
    await rejects(() => set(1, 1, { e: 0 }), /changed in the meantime/);
    assert.deepEqual((await pockets()).monthly, 0);
  });

  await test("PK-04 choosing nothing set aside still counts as configured", async () => {
    await fixture(1000);
    await set(0, 0);
    assert.equal((await summary()).configured, true);
    assert.equal((await q("select * from public.pocket_moves")).length, 0);
  });

  await test("PK-05 overspending is recorded, shows a shortage, and pockets can be lowered in steps", async () => {
    const f = await ready();
    await spend(f, 2_300_000, "bulanan");
    let p = await pockets();
    assert.deepEqual([p.monthly, p.daily, p.short], [0, 0, 300_000]);
    assert.equal(await gap(), 0);
    await set(5_000_000, 2_900_000);
    await rejects(() => set(5_000_000, 2_950_000), /more than your total money/);
    await set(5_000_000, 2_700_000);
    p = await pockets();
    assert.deepEqual([p.monthly, p.short], [0, 0]);
  });

  await test("PK-06 a pocket cannot go below zero, fees included", async () => {
    const f = await ready();
    await rejects(() => spend(f, 3_500_000, "tabungan"), /does not have enough/);
    await rejects(() => spend(f, 3_000_000, "tabungan", { fee: 1 }), /does not have enough/);
    const id = await spend(f, 2_999_999.99, "tabungan", { fee: 0.01 });
    assert.equal((await pockets()).savings, 0);
    await rejects(() => spend(f, 0.01, "tabungan"), /does not have enough/);
    await rejects(
      () => update(f, id, { type: "expense", amount: 3_000_000.01, date: "2026-02-01" }),
      /does not have enough/,
    );
    assert.equal((await pockets()).savings, 0);
  });

  await test("PK-07 edits keep the stored pocket for older clients and can switch it", async () => {
    const f = await ready();
    const id = await spend(f, 500_000, "tabungan");
    const date = await today();
    const pocketOf = () => scalar("select pocket from public.transactions where id=$1", [id]);
    await update(f, id, { type: "expense", amount: 400_000, date });
    assert.equal(await pocketOf(), "tabungan");
    assert.equal((await pockets()).savings, 2_600_000);
    await update(f, id, { type: "expense", amount: 400_000, date, pocket: "darurat" });
    let p = await pockets();
    assert.deepEqual([p.savings, p.emergency], [3_000_000, 4_600_000]);
    await update(f, id, { type: "income", amount: 400_000, date, categoryId: f.incomeCat });
    assert.equal(await pocketOf(), "bulanan");
    p = await pockets();
    assert.deepEqual([p.emergency, p.monthly], [5_000_000, 2_400_000]);
    const plain = await tx(f, "expense", 100, {});
    assert.equal(
      await scalar("select pocket from public.transactions where id=$1", [plain]),
      "bulanan",
    );
  });

  await test("PK-08 only spending takes a pocket; income, fees and transfers stay monthly", async () => {
    const f = await ready();
    await rejects(() => tx(f, "income", 100, { pocket: "tabungan" }), /Only spending/);
    await rejects(() => tx(f, "fee", 100, { pocket: "darurat" }), /Only spending/);
    await rejects(() => spend(f, 100, "liburan"), /valid pocket/);
    await tx(f, "income", 1_000_000, {});
    await tr(f, 500_000, { fee: 2500, feeKind: "bi_fast" });
    const p = await pockets();
    assert.deepEqual([p.emergency, p.savings, p.monthly], [5_000_000, 3_000_000, 2_997_500]);
    const page = await scalar("select public.ledger_page()");
    assert.equal(page.entries.find((e) => e.kind === "transfer").pocket, undefined);
    assert.equal(page.entries.find((e) => e.flavor === "income").pocket, "bulanan");
  });

  await test("PK-09 physical account limits still win over the pocket", async () => {
    const f = await ready();
    await tr(f, 350_000);
    await rejects(
      () => spend(f, 800_000, "tabungan", { accountId: f.b }),
      /account balance negative/,
    );
    assert.equal((await pockets()).savings, 3_000_000);
  });

  await test("PK-10 days left on month ends, leap years, new year and paydays", async () => {
    await fixture();
    await owner();
    // The same cases run against src/lib/pockets.ts in tests/pockets.test.ts.
    for (const c of JSON.parse(fs.readFileSync("tests/pocket-periods.json", "utf8"))) {
      const [r] = await q(
        "select period_start::text s,period_end::text e,days_left n from private.pocket_period($1::date,$2::int)",
        [c.today, c.payday],
      );
      assert.deepEqual([r.s, r.e, r.n], [c.start, c.end, c.daysLeft], `${c.today}/${c.payday}`);
    }
  });

  await test("PK-11 today's and this period's spending count monthly money only", async () => {
    const f = await ready();
    await spend(f, 100_000, "bulanan", { date: await today(), fee: 1000 });
    await spend(f, 200_000, "tabungan", { date: await today() });
    await tr(f, 50_000, { date: await today(), fee: 2500, feeKind: "bi_fast" });
    const s = await summary();
    assert.equal(num(s.spent_today), 103_500);
    assert.equal(num(s.spent_period), 103_500);
    assert.equal(s.as_of, await today());
  });

  await test("PK-12 purchases from savings do not raise usual monthly spending", async () => {
    const f = await ready();
    const last = await scalar(
      "select (date_trunc('month',public.book_today())-interval '10 days')::date::text",
    );
    await spend(f, 100_000, "bulanan", { date: last });
    await spend(f, 900_000, "tabungan", { date: last });
    const month = (await summary()).months.at(-1);
    assert.equal(num(month.outflow), 100_000);
    assert.equal(month.expense_entries, 1);
  });

  await test("PK-13 pockets are free; a custom payday is Pro on the server", async () => {
    const u = randomUUID();
    await owner();
    await q("insert into auth.users(id,email) values($1,$2)", [u, `pk-${u}@example.invalid`]);
    await provision(u, "active", "free");
    await account({
      name: "Only",
      type: "bank",
      initial_balance: 1000,
      opening_date: "2026-01-01",
    });
    await set(500, 200);
    assert.equal((await pockets()).monthly, 300);
    const save = (payload) => q("select public.save_money_profile($1)", [JSON.stringify(payload)]);
    await rejects(() => save({ payday: 25 }), /Lifetime Pro/);
    await save({ payday: null });
    await provision(u, "active", "pro");
    for (const bad of [0, 32, 1.5, "25"]) await rejects(() => save({ payday: bad }), /payday/);
    await save({ payday: 31 });
    assert.equal((await summary()).profile.payday, 31);
    await save({ payday: 25 });
    const s = await summary();
    assert.equal(s.profile.payday, 25);
    assert.equal(s.period_start.slice(8), "25");
    // Saving other settings keeps the pockets.
    await save({ dependents_profile: "single" });
    assert.equal((await summary()).configured, true);
    assert.equal((await pockets()).emergency, 500);
  });

  await test("PK-14 members cannot see each other's pockets; pending and anonymous are rejected", async () => {
    const f = await ready();
    await role(f.v);
    assert.equal((await q("select * from public.pocket_moves")).length, 0);
    const s = await summary();
    assert.deepEqual([s.configured, num(s.emergency), num(s.savings)], [false, 0, 0]);
    await owner();
    for (const fn of [
      "public.pocket_summary()",
      "public.set_pockets(numeric,numeric,numeric,numeric,uuid)",
    ])
      assert.equal(await scalar("select has_function_privilege('anon',$1,'EXECUTE')", [fn]), false);
    await provision(f.u, "pending", "keep");
    await rejects(() => summary(), /Active access is required/);
    await rejects(
      () => scalar("select public.set_pockets(0,0,0,0,$1)", [randomUUID()]),
      /access is not active/,
    );
  });

  await test("PK-15 settings are partial, validated and audited; removed ones are gone", async () => {
    const f = await fixture();
    const save = (payload) => q("select public.save_money_profile($1)", [JSON.stringify(payload)]);
    await save({ dependents_profile: "family", manual_monthly_expense: "4500000.50" });
    await save({ dependents_profile: "family" });
    await save({ manual_monthly_expense: null, custom_multiplier: 12, manual_ef_target: "100" });
    const p = (await summary()).profile;
    assert.deepEqual(
      [
        p.dependents_profile,
        p.manual_monthly_expense,
        p.custom_multiplier,
        num(p.manual_ef_target),
      ],
      ["family", null, 12, 100],
    );
    for (const bad of [
      { unknown: 1 },
      { risk_profile: "moderate" },
      { horizon: "lt1" },
      { has_high_interest_debt: true },
      { manual_monthly_expense: "-1" },
      { manual_monthly_expense: "0" },
      { manual_monthly_expense: "1.005" },
      { manual_monthly_expense: "NaN" },
      { manual_monthly_expense: 100 },
      { custom_multiplier: 5 },
      { dependents_profile: "rich" },
      [],
    ])
      await rejects(() => save(bad), /MAYLIS:/);
    await rejects(() => q("update public.money_profiles set custom_multiplier=3"), /permission/);
    await owner();
    assert.equal(
      num(
        await scalar(
          "select count(*) from private.financial_events where user_id=$1 and operation='save_money_profile'",
          [f.u],
        ),
      ),
      2,
    );
    assert.equal(
      await scalar(
        "select has_function_privilege('anon','public.save_money_profile(jsonb)','EXECUTE')",
      ),
      false,
    );
    for (const name of ["public.account_purposes"])
      assert.equal(await scalar("select to_regclass($1)::text", [name]), null);
    for (const fn of ["public.money_health_snapshot()", "public.set_account_purpose(uuid,text)"])
      assert.equal(await scalar("select to_regprocedure($1)::text", [fn]), null);
  });

  await test("PK-16 Free keeps the basic settings; multiplier and target are Pro on the server", async () => {
    const f = await fixture();
    await owner();
    await q("update public.profiles set plan='free' where user_id=$1", [f.u]);
    await role(f.u);
    const save = (payload) => q("select public.save_money_profile($1)", [JSON.stringify(payload)]);
    await save({ dependents_profile: "single", manual_monthly_expense: "100" });
    for (const payload of [{ custom_multiplier: 3 }, { manual_ef_target: "100" }])
      await rejects(() => save(payload), /Lifetime Pro/);
    await save({ custom_multiplier: null, manual_ef_target: null });
  });
}
