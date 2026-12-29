/** Upgrade populated original schema; failures must roll back, never repair data silently. */
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const files = fs.readdirSync("supabase/migrations").sort(),
  migration = (f) => fs.readFileSync("supabase/migrations/" + f, "utf8");
const results = [];
async function legacy() {
  const db = new PGlite();
  await db.exec(
    `CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb,email_confirmed_at timestamptz);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;`,
  );
  for (const f of files.slice(0, 5)) await db.exec(migration(f));
  const u = randomUUID(),
    v = randomUUID(),
    a = randomUUID(),
    b = randomUUID();
  await db.query("insert into auth.users(id) values($1),($2)", [u, v]);
  await db.query(
    "insert into public.accounts(id,user_id,name,type,initial_balance,created_at) values($1,$2,'Legacy bank','bank',100,'2026-01-01'),($3,$4,'Private bank','bank',100,'2026-01-01')",
    [a, u, b, v],
  );
  const scalar = async (sql, params = []) =>
    Object.values((await db.query(sql, params)).rows[0])[0];
  return { db, u, v, a, b, scalar };
}
async function test(name, fn) {
  const f = await legacy();
  try {
    await fn(f);
    results.push({ name, status: "pass" });
    console.log("PASS", name);
  } catch (e) {
    results.push({ name, status: "fail", message: e.message });
    console.error("FAIL", name, e.message);
  } finally {
    await f.db.close();
  }
}
const upgrade = async (db) => {
  for (const f of files.slice(5)) await db.exec(migration(f));
};
async function blocked(f, pattern) {
  await assert.rejects(() => upgrade(f.db), pattern);
  await f.db.exec("ROLLBACK");
  assert.equal(
    await f.scalar("select access_status from public.profiles where user_id=$1", [f.u]),
    "active",
  );
  assert.equal(await f.scalar("select to_regclass('private.entitlement_events')"), null);
  assert.equal(Number(await f.scalar("select count(*) from public.accounts")), 2);
}
await test("Populated upgrade preserves ledger, marks inferred dates and requires verified reprovisioning", async (f) => {
  const id = randomUUID();
  await f.db.query(
    "insert into public.transactions(id,user_id,account_id,type,amount,transaction_date) values($1,$2,$3,'expense',20,'2026-02-01')",
    [id, f.u, f.a],
  );
  await upgrade(f.db);
  assert.equal(
    Number(await f.scalar("select amount from public.transactions where id=$1", [id])),
    20,
  );
  assert.equal(
    await f.scalar("select access_status from public.profiles where user_id=$1", [f.u]),
    "pending",
  );
  assert.equal(
    await f.scalar("select opening_date_assumed from public.accounts where id=$1", [f.a]),
    true,
  );
  assert.equal(
    await f.scalar("select history_locked from public.accounts where id=$1", [f.a]),
    true,
  );
  await f.db.exec("BEGIN;SET LOCAL ROLE service_role");
  await f.db.query("select public.provision_access($1,'active','reviewed-member')", [f.u]);
  await f.db.exec("SET LOCAL ROLE authenticated");
  await f.db.query("select set_config('request.jwt.claim.sub',$1,true)", [f.u]);
  assert.equal(
    Number(
      await f.scalar("select balance from public.account_balances where account_id=$1", [f.a]),
    ),
    80,
  );
  await f.db.exec("COMMIT");
});
await test("Legacy transfer fees gain the 'other' channel without changing any balance", async (f) => {
  const second = randomUUID(),
    paid = randomUUID(),
    free = randomUUID();
  await f.db.query(
    "insert into public.accounts(id,user_id,name,type,initial_balance,created_at) values($1,$2,'Legacy wallet','ewallet',100,'2026-01-01')",
    [second, f.u],
  );
  await f.db.query(
    "insert into public.transfers(id,user_id,from_account_id,to_account_id,amount,fee_amount,transaction_date) values($1,$3,$4,$5,20,5,'2026-02-01'),($2,$3,$4,$5,10,0,'2026-02-02')",
    [paid, free, f.u, f.a, second],
  );
  await upgrade(f.db);
  assert.equal(
    await f.scalar("select fee_kind from public.transfers where id=$1", [paid]),
    "other",
  );
  assert.equal(await f.scalar("select fee_kind from public.transfers where id=$1", [free]), null);
  const sum = async (a) =>
    Number(
      await f.scalar("select sum(delta) from public.account_movements where account_id=$1", [a]),
    );
  assert.equal(await sum(f.a), 65);
  assert.equal(await sum(second), 130);
});
await test("Upgraded legacy data starts with empty reconciliations and a working cost report", async (f) => {
  const wallet = randomUUID();
  await f.db.query(
    "insert into public.accounts(id,user_id,name,type,initial_balance,created_at) values($1,$2,'Legacy wallet','ewallet',100,'2026-01-01')",
    [wallet, f.u],
  );
  await f.db.query(
    "insert into public.transfers(user_id,from_account_id,to_account_id,amount,fee_amount,transaction_date) values($1,$2,$3,20,5,'2026-02-01')",
    [f.u, f.a, wallet],
  );
  await upgrade(f.db);
  // Members that existed before the Pro migration are grandfathered, with an audit record.
  assert.equal(await f.scalar("select plan from public.profiles where user_id=$1", [f.u]), "pro");
  assert.equal(
    Number(
      await f.scalar(
        "select count(*) from private.plan_grants where user_id=$1 and source='grandfather'",
        [f.u],
      ),
    ),
    1,
  );
  assert.equal(Number(await f.scalar("select count(*) from public.account_reconciliations")), 0);
  assert.equal(Number(await f.scalar("select count(*) from public.balance_adjustments")), 0);
  await f.db.exec("BEGIN;SET LOCAL ROLE service_role");
  await f.db.query("select public.provision_access($1,'active','reviewed-member')", [f.u]);
  await f.db.exec("SET LOCAL ROLE authenticated");
  await f.db.query("select set_config('request.jwt.claim.sub',$1,true)", [f.u]);
  const status = (
    await f.db.query(
      "select reconciliation_count,last_reconciled_date from public.account_reconciliation_status where account_id=$1",
      [f.a],
    )
  ).rows[0];
  assert.equal(status.reconciliation_count, 0);
  assert.equal(status.last_reconciled_date, null);
  const report = await f.scalar(
    "select public.fee_leak_report('2026-01-01',public.book_today(),null)",
  );
  assert.equal(Number(report.total), 5);
  assert.equal(report.by_kind[0].kind, "other");
  const rec = await f.scalar(
    "select public.reconcile_account($1,public.book_today(),'80.00','dari m-banking',$2,null)",
    [f.a, randomUUID()],
  );
  assert.equal(rec.computedBalance, "75.00");
  assert.equal(rec.delta, "5.00");
  assert.equal(
    Number(
      await f.scalar("select balance from public.account_balances where account_id=$1", [f.a]),
    ),
    80,
  );
  await f.db.exec("COMMIT");
});
await test("Allocation migration leaves upgraded balances alone and can be run again", async (f) => {
  await f.db.query(
    "insert into public.transactions(user_id,account_id,type,amount,transaction_date) values($1,$2,'expense',20,'2026-02-01')",
    [f.u, f.a],
  );
  const mine = files.find((n) => n.endsWith("_money_allocation.sql"));
  for (const n of files.slice(5).filter((n) => n < mine)) await f.db.exec(migration(n));
  const balances = async () =>
    (
      await f.db.query(
        "select account_id,sum(delta)::text as balance from public.account_movements group by account_id order by account_id",
      )
    ).rows;
  const before = await balances();
  await f.db.exec(migration(mine));
  assert.deepEqual(await balances(), before);
  await f.db.exec(migration(mine));
  assert.deepEqual(await balances(), before);
  assert.equal(Number(await f.scalar("select count(*) from public.account_purposes")), 0);
  for (const n of files.filter((n) => n > mine)) await f.db.exec(migration(n));
  assert.deepEqual(await balances(), before);
  assert.equal(Number(await f.scalar("select count(*) from public.money_profiles")), 0);
  await f.db.exec("BEGIN;SET LOCAL ROLE service_role");
  await f.db.query("select public.provision_access($1,'active','reviewed-member')", [f.u]);
  await f.db.exec("SET LOCAL ROLE authenticated");
  await f.db.query("select set_config('request.jwt.claim.sub',$1,true)", [f.u]);
  const summary = await f.scalar(
    "select public.dashboard_summary('2026-01-01',public.book_today())",
  );
  assert.equal(Number(summary.reconciliation_gap), 0);
  assert.equal(Number(summary.total_money), 80);
  const pockets = await f.scalar("select public.pocket_summary()");
  assert.equal(Number(pockets.total_money), 80);
  assert.equal(pockets.configured, false);
  assert.equal(pockets.first_entry_date, "2026-02-01");
  await f.db.exec("COMMIT");
});
await test("Pocket migration converts account purposes once, keeps balances and the old app's calls", async (f) => {
  const pocketFile = files.find((n) => n.endsWith("_virtual_pockets.sql"));
  const add = async (name, amount) => {
    const id = randomUUID();
    await f.db.query(
      "insert into public.accounts(id,user_id,name,type,initial_balance,created_at) values($1,$2,$3,'bank',$4,'2026-01-01')",
      [id, f.u, name, amount],
    );
    return id;
  };
  const savings = await add("Savings", 30),
    invest = await add("Invest", 50);
  await f.db.query(
    "insert into public.transactions(user_id,account_id,type,amount,transaction_date) values($1,$2,'expense',20,'2026-02-01')",
    [f.u, f.a],
  );
  for (const n of files.slice(5).filter((n) => n < pocketFile)) await f.db.exec(migration(n));
  await f.db.query(
    "insert into public.account_purposes(user_id,account_id,purpose) values($1,$2,'darurat'),($1,$3,'tabungan'),($1,$4,'investasi')",
    [f.u, f.a, savings, invest],
  );
  const balances = async () =>
    (
      await f.db.query(
        "select account_id,balance::text from public.account_balances order by account_id",
      )
    ).rows;
  const before = await balances();
  const pockets = async () =>
    (
      await f.db.query(
        "select pocket,amount::float8 amount,source from public.pocket_moves order by pocket",
      )
    ).rows;
  const converted = [
    { pocket: "darurat", amount: 80, source: "conversion" },
    { pocket: "tabungan", amount: 80, source: "conversion" },
  ];
  await f.db.exec(migration(pocketFile));
  assert.deepEqual(await balances(), before);
  assert.deepEqual(await pockets(), converted);
  await f.db.exec(migration(pocketFile));
  assert.deepEqual(await balances(), before);
  assert.deepEqual(await pockets(), converted);
  const cleanup = files.find((n) => n.endsWith("_remove_legacy_money_fields.sql"));
  for (const n of files.filter((n) => n > pocketFile && n < cleanup)) {
    await f.db.exec(migration(n));
    await f.db.exec(migration(n));
  }
  assert.deepEqual(await balances(), before);
  assert.deepEqual(await pockets(), converted);
  assert.equal(
    Number(await f.scalar("select count(*) from public.transactions where pocket<>'bulanan'")),
    0,
  );
  await f.db.exec("BEGIN;SET LOCAL ROLE service_role");
  await f.db.query("select public.provision_access($1,'active','reviewed-member')", [f.u]);
  await f.db.exec("SET LOCAL ROLE authenticated");
  await f.db.query("select set_config('request.jwt.claim.sub',$1,true)", [f.u]);
  const s = await f.scalar("select public.pocket_summary()");
  assert.deepEqual(
    [s.configured, Number(s.total_money), Number(s.emergency), Number(s.savings)],
    [true, 160, 80, 80],
  );
  const d = await f.scalar("select public.dashboard_summary('2026-01-01',public.book_today())");
  assert.equal(Number(d.reconciliation_gap), 0);
  // The app deployed before this migration still works until it is replaced.
  assert.equal(Number((await f.scalar("select public.money_health_snapshot()")).total_money), 160);
  await f.db.query("select public.set_account_purpose($1,null)", [invest]);
  await f.db.query("select public.save_money_profile($1)", [
    JSON.stringify({ dependents_profile: "single", has_high_interest_debt: true }),
  ]);
  await f.db.exec("COMMIT");

  // The final clean-up, once the new app is live: twice, with nothing else changing.
  for (let run = 0; run < 2; run++) {
    await f.db.exec(migration(cleanup));
    assert.deepEqual(await balances(), before);
    assert.deepEqual(await pockets(), converted);
  }
  assert.equal(await f.scalar("select to_regclass('public.account_purposes')::text"), null);
  assert.deepEqual(
    (
      await f.db.query(
        "select column_name from information_schema.columns where table_schema='public' and table_name='money_profiles' and column_name in ('risk_profile','horizon','has_high_interest_debt')",
      )
    ).rows,
    [],
  );
  await f.db.exec("BEGIN;SET LOCAL ROLE authenticated");
  await f.db.query("select set_config('request.jwt.claim.sub',$1,true)", [f.u]);
  const after = await f.scalar("select public.pocket_summary()");
  assert.deepEqual(
    [Number(after.emergency), Number(after.savings), after.profile.dependents_profile],
    [80, 80, "single"],
  );
  const gap = await f.scalar("select public.dashboard_summary('2026-01-01',public.book_today())");
  assert.equal(Number(gap.reconciliation_gap), 0);
  await f.db.exec("COMMIT");
  // Repeating the pocket migration by mistake fails as a whole and changes nothing.
  await assert.rejects(() => f.db.exec(migration(pocketFile)));
  await f.db.exec("ROLLBACK");
  assert.deepEqual(await pockets(), converted);
});
await test("Clean-up keeps account purposes set late, and refuses to run out of order", async (f) => {
  const cleanup = files.find((n) => n.endsWith("_remove_legacy_money_fields.sql"));
  const payday = files.find((n) => n.endsWith("_payday_month_end.sql"));
  for (const n of files.slice(5).filter((n) => n < payday)) await f.db.exec(migration(n));
  await f.db.query(
    "insert into public.account_purposes(user_id,account_id,purpose) values($1,$2,'investasi')",
    [f.u, f.a],
  );
  await assert.rejects(() => f.db.exec(migration(cleanup)), /payday_month_end first/);
  await f.db.exec("ROLLBACK");
  assert.equal(Number(await f.scalar("select count(*) from public.account_purposes")), 1);
  await f.db.exec(migration(payday));
  await f.db.exec(migration(cleanup));
  assert.deepEqual(
    (await f.db.query("select pocket,amount::float8 amount,source from public.pocket_moves")).rows,
    [{ pocket: "tabungan", amount: 100, source: "conversion" }],
  );
});
await test("Cross-user legacy account references stop upgrade without deleting evidence", async (f) => {
  await f.db.query(
    "insert into public.transactions(user_id,account_id,type,amount,transaction_date) values($1,$2,'income',20,'2026-02-01')",
    [f.u, f.b],
  );
  await blocked(f, /ownership\/category/);
  assert.equal(Number(await f.scalar("select count(*) from public.transactions")), 1);
});
await test("Cross-user legacy category references stop upgrade without reassigning", async (f) => {
  const c = randomUUID();
  await f.db.query(
    "insert into public.categories(id,user_id,name,type) values($1,$2,'Private','expense')",
    [c, f.v],
  );
  await f.db.query(
    "insert into public.transactions(user_id,account_id,type,amount,transaction_date,category_id) values($1,$2,'expense',20,'2026-02-01',$3)",
    [f.u, f.a, c],
  );
  await blocked(f, /ownership\/category/);
  assert.equal(await f.scalar("select category_id from public.transactions"), c);
});
await test("Future legacy entries stop upgrade without counting future money", async (f) => {
  await f.db.query(
    "insert into public.transactions(user_id,account_id,type,amount,transaction_date) values($1,$2,'income',20,'2099-01-01')",
    [f.u, f.a],
  );
  await blocked(f, /invalid or future/);
});
await test("Legacy NaN stops upgrade without rounding or deleting", async (f) => {
  await f.db.query("update public.accounts set initial_balance='NaN' where id=$1", [f.a]);
  await blocked(f, /invalid or future/);
  assert.equal(
    await f.scalar("select initial_balance::text from public.accounts where id=$1", [f.a]),
    "NaN",
  );
});
await test("Historically overdrawn legacy data rolls back even late migration changes", async (f) => {
  await f.db.query(
    "insert into public.transactions(user_id,account_id,type,amount,transaction_date) values($1,$2,'expense',101,'2026-02-01')",
    [f.u, f.a],
  );
  await blocked(f, /negative/);
  assert.equal(Number(await f.scalar("select count(*) from public.transactions")), 1);
});
fs.mkdirSync("test-results", { recursive: true });
fs.writeFileSync("test-results/database-upgrade.json", JSON.stringify(results, null, 2));
console.log(
  `${results.filter((r) => r.status === "pass").length}/${results.length} upgrade cases passed.`,
);
if (results.some((r) => r.status === "fail")) process.exitCode = 1;
