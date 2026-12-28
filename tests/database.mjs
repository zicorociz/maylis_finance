import { PGlite } from "@electric-sql/pglite";
import { Client } from "pg";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const root = path.resolve(import.meta.dirname, "..");
const url = process.env.TEST_DATABASE_URL;
if (url && process.env.ALLOW_DISPOSABLE_DATABASE !== "yes")
  throw new Error("Use only a disposable database; set ALLOW_DISPOSABLE_DATABASE=yes.");
const pg = url ? new Client({ connectionString: url }) : null;
if (pg) await pg.connect();
const wasm = pg ? null : new PGlite();
const db = {
  query: (s, p = []) => (pg ? pg.query(s, p) : wasm.query(s, p)),
  exec: (s) => (pg ? pg.query(s) : wasm.exec(s)),
};
const results = {
  engine: pg ? "PostgreSQL multi-session" : "PGlite (single session)",
  migrations: [],
  tests: [],
  concurrency: pg
    ? "pending"
    : "external gate: set TEST_DATABASE_URL for a disposable native PostgreSQL database",
};
await db.exec(`CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
 CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb DEFAULT '{}',email_confirmed_at timestamptz);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;GRANT EXECUTE ON FUNCTION auth.uid() TO PUBLIC;`);
for (const name of fs.readdirSync(root + "/supabase/migrations").sort()) {
  await db.exec(fs.readFileSync(root + "/supabase/migrations/" + name, "utf8"));
  results.migrations.push(name);
}
const q = async (s, p = []) => (await db.query(s, p)).rows;
const scalar = async (s, p = []) => Object.values((await q(s, p))[0])[0];
const today = await scalar("select public.book_today()::text");
async function role(u, r = "authenticated") {
  await db.exec(`SET LOCAL ROLE ${r}`);
  await q("select set_config('request.jwt.claim.sub',$1,true)", [u ?? ""]);
}
async function owner() {
  await db.exec("RESET ROLE");
}
async function provision(u, s = "active", plan = "pro") {
  await owner();
  await role(null, "service_role");
  await q("select public.provision_access($1,$2,$3)", [u, s, randomUUID()]);
  if (plan === "pro") await q("select public.grant_pro($1,$2)", [u, "test:" + randomUUID()]);
  await role(u);
}
async function fixture(balance = 1000) {
  const u = randomUUID(),
    v = randomUUID();
  await q(
    "insert into auth.users(id,email) values($1,'a@example.invalid'),($2,'b@example.invalid')",
    [u, v],
  );
  await provision(u);
  const a = await account({
    name: "Bank",
    type: "bank",
    initial_balance: balance,
    opening_date: "2026-01-01",
  });
  const b = await account({
    name: "Cash",
    type: "cash",
    initial_balance: 0,
    opening_date: "2026-01-01",
  });
  await provision(v);
  const other = await account({
    name: "Other",
    type: "bank",
    initial_balance: 1000,
    opening_date: "2026-01-01",
  });
  const foreignCat = await scalar(
    "select public.manage_category('create','Private category','expense')",
  );
  await role(u);
  const cat = await scalar(
    "select id from public.categories where name='Food' and user_id is null",
  );
  const incomeCat = await scalar(
    "select id from public.categories where name='Salary' and user_id is null",
  );
  return { u, v, a, b, other, foreignCat, cat, incomeCat };
}
const account = async (p, id = null, action = "create", request = randomUUID()) =>
  scalar("select public.manage_account($1,$2,$3,$4)", [action, JSON.stringify(p), id, request]);
const entry = async (kind, p, id = null, action = "create", request = randomUUID()) =>
  scalar("select public.mutate_entry($1,$2,$3,$4,$5)", [
    kind,
    action,
    JSON.stringify(p),
    id,
    request,
  ]);
const tx = async (f, type, amount, extra = {}) =>
  entry("transaction", {
    accountId: f.a,
    type,
    amount,
    fee: 0,
    date: today,
    categoryId: type === "income" ? f.incomeCat : type === "expense" ? f.cat : null,
    ...extra,
  });
const tr = async (f, amount, extra = {}) =>
  entry("transfer", {
    fromAccountId: f.a,
    toAccountId: f.b,
    amount,
    fee: 0,
    date: today,
    ...extra,
  });
const balance = async (a) =>
  Number(
    await scalar(
      "select sum(delta) from public.account_movements where account_id=$1 and effective_date<=public.book_today()",
      [a],
    ),
  );
async function rejects(fn, pattern) {
  await db.exec("SAVEPOINT expected");
  let error;
  try {
    await fn();
  } catch (e) {
    error = e;
  }
  await db.exec("ROLLBACK TO SAVEPOINT expected");
  await db.exec("RELEASE SAVEPOINT expected");
  assert.ok(error, "Expected rejection");
  if (pattern) assert.match(error.message, pattern);
  return error;
}
async function test(name, fn) {
  await db.exec("BEGIN");
  try {
    await fn();
    results.tests.push({ name, status: "pass" });
    console.log("PASS", name);
  } catch (e) {
    results.tests.push({ name, status: "fail", message: e.message });
    console.error("FAIL", name, e.message);
  } finally {
    await db.exec("ROLLBACK");
  }
}
await test("SEC-01 default pending and all profile escalation paths denied", async () => {
  const u = randomUUID();
  await q("insert into auth.users(id) values($1)", [u]);
  await role(u);
  assert.equal(await scalar("select access_status from public.profiles"), "pending");
  await rejects(() => q("update public.profiles set access_status='active'"), /permission denied/);
  await rejects(() => q("delete from public.profiles"), /permission denied/);
  await rejects(
    () => q("insert into public.profiles(user_id) values($1)", [u]),
    /permission denied/,
  );
  await rejects(
    () => q("select public.provision_access($1,'active','forged')", [u]),
    /permission denied/,
  );
  await provision(u);
  assert.equal(await scalar("select access_status from public.profiles"), "active");
});
await test("AUTH-01 email confirmation activates pending members once, with an audit trail", async () => {
  const u = randomUUID();
  await q("insert into auth.users(id,email) values($1,'c@example.invalid')", [u]);
  const status = () => scalar("select access_status from public.profiles where user_id=$1", [u]);
  assert.equal(await status(), "pending");
  await q("update auth.users set email_confirmed_at=now() where id=$1", [u]);
  assert.equal(await status(), "active");
  assert.deepEqual(
    await q(
      "select previous_status,next_status,reference from private.entitlement_events where user_id=$1",
      [u],
    ),
    [{ previous_status: "pending", next_status: "active", reference: "email-verified:" + u }],
  );
  // An operator can move the member back to pending; touching an already-confirmed
  // email must not silently reactivate it (only the NULL -> confirmed transition does).
  await q("select public.provision_access($1,'pending',$2)", [u, randomUUID()]);
  await q("update auth.users set email_confirmed_at=now() where id=$1", [u]);
  assert.equal(await status(), "pending");
});
await test("AUTH-02 confirmation never reopens paused access; pre-confirmed users start active", async () => {
  const paused = randomUUID(),
    confirmed = randomUUID();
  await q("insert into auth.users(id,email) values($1,'e@example.invalid')", [paused]);
  await q("select public.provision_access($1,'inactive',$2)", [paused, randomUUID()]);
  await q("update auth.users set email_confirmed_at=now() where id=$1", [paused]);
  assert.equal(
    await scalar("select access_status from public.profiles where user_id=$1", [paused]),
    "inactive",
  );
  assert.equal(
    await scalar("select count(*)::int from private.entitlement_events where reference=$1", [
      "email-verified:" + paused,
    ]),
    0,
  );
  await q(
    "insert into auth.users(id,email,email_confirmed_at) values($1,'f@example.invalid',now())",
    [confirmed],
  );
  assert.equal(
    await scalar("select access_status from public.profiles where user_id=$1", [confirmed]),
    "active",
  );
  assert.equal(
    await scalar("select count(*)::int from private.entitlement_events where reference=$1", [
      "email-verified:" + confirmed,
    ]),
    1,
  );
});
await test("AUTH-03 API roles cannot run the activation functions", async () => {
  const u = randomUUID();
  await q("insert into auth.users(id,email) values($1,'g@example.invalid')", [u]);
  await role(u);
  await rejects(() => q("select public.handle_email_confirmed()"), /permission denied/);
  await rejects(() => q("select public.handle_new_user()"), /permission denied/);
  await rejects(() => q("update auth.users set email_confirmed_at=now()"), /permission denied/);
});
await test("SEC-02 inactive pending missing-profile API denial", async () => {
  const f = await fixture();
  for (const s of ["inactive", "pending"]) {
    await provision(f.u, s);
    assert.equal((await q("select * from public.accounts")).length, 0);
    assert.equal((await q("select * from public.account_movements")).length, 0);
    await rejects(() => tx(f, "income", 10), /not active/);
    await rejects(() => account({ name: "Bypass", type: "bank" }), /not active/);
  }
  await owner();
  await q("delete from public.profiles where user_id=$1", [f.u]);
  await role(f.u);
  await rejects(() => tx(f, "income", 10), /not active/);
});
await test("SEC-03/04 foreign accounts categories and transfer endpoints rejected", async () => {
  const f = await fixture();
  await rejects(() => tx(f, "income", 1, { accountId: f.other }), /not found/);
  await rejects(() => tx(f, "expense", 1, { categoryId: f.foreignCat }), /matching category/);
  await rejects(() => tr(f, 1, { fromAccountId: f.other }), /not found/);
  await rejects(() => tr(f, 1, { toAccountId: f.other }), /not found/);
  assert.equal((await q("select * from public.accounts where id=$1", [f.other])).length, 0);
  assert.equal((await q("select * from public.categories where id=$1", [f.foreignCat])).length, 0);
});
await test("FIN-01 direct ledger/account/category mutations rejected", async () => {
  const f = await fixture();
  for (const t of ["transactions", "transfers", "balance_adjustments", "accounts", "categories"]) {
    await rejects(() => q(`delete from public.${t}`), /permission denied/);
    await rejects(() => q(`update public.${t} set user_id=$1`, [f.u]), /permission denied/);
  }
  await rejects(
    () =>
      q(
        "insert into public.transactions(user_id,account_id,type,amount,transaction_date) values($1,$2,'expense',2000,$3)",
        [f.u, f.a, today],
      ),
    /permission denied/,
  );
  assert.equal(await balance(f.a), 1000);
});
await test("FIN-02 account deletion with history rejected; unused deletion succeeds", async () => {
  const f = await fixture(100);
  await tr(f, 100);
  await tx(f, "expense", 80, { accountId: f.b });
  await rejects(() => account({}, f.a, "delete"), /Archive it/);
  assert.equal(await balance(f.b), 20);
  const empty = await account({
    name: "Unused",
    type: "cash",
    initial_balance: 0,
    opening_date: today,
  });
  await account({}, empty, "delete");
  assert.equal((await q("select * from public.accounts where id=$1", [empty])).length, 0);
});
await test("FIN-03 opening/type locked after history; explicit correction preserved", async () => {
  const f = await fixture(100);
  await tx(f, "expense", 80);
  await rejects(() => account({ initial_balance: 10 }, f.a, "update"), /locked/);
  await rejects(() => account({ type: "cash" }, f.a, "update"), /locked/);
  await entry("adjustment", {
    accountId: f.a,
    amount: 10,
    date: today,
    description: "Counted cash correction",
  });
  assert.equal(await balance(f.a), 30);
  await rejects(
    () =>
      entry("adjustment", {
        accountId: f.a,
        amount: -40,
        date: today,
        description: "Invalid correction",
      }),
    /negative/,
  );
  assert.equal(await balance(f.a), 30);
});
await test("FIN-07 future booking rejected, historical overdraft rejected", async () => {
  const f = await fixture(0);
  await rejects(() => tx(f, "income", 100, { date: "2099-01-01" }), /Future/);
  await tx(f, "income", 100);
  await rejects(() => tx(f, "expense", 80, { date: "2026-01-02" }), /negative/);
  await rejects(() => tx(f, "income", 1, { date: "2025-12-31" }), /before.*opening/);
});
await test("FIN-10 finite positive precise amounts enforced", async () => {
  const f = await fixture();
  for (const x of ["NaN", "Infinity", "-Infinity", -1, 0, "1.001", "99999999999999"])
    await rejects(() => tx(f, "income", x), /valid amount/);
  for (const x of ["NaN", -1, "0.001"])
    await rejects(() => tx(f, "income", 1, { fee: x }), /valid amount/);
  await tx(f, "income", "12.34");
  assert.equal(await balance(f.a), 1012.34);
});
await test("FIN-09 request replay and changed payload conflict", async () => {
  const f = await fixture(0),
    r = randomUUID();
  const p = {
    accountId: f.a,
    type: "income",
    amount: 100,
    fee: 0,
    date: today,
    categoryId: f.incomeCat,
  };
  const a = await entry("transaction", p, null, "create", r);
  assert.equal(await entry("transaction", p, null, "create", r), a);
  assert.equal(await balance(f.a), 100);
  await rejects(
    () => entry("transaction", { ...p, amount: 101 }, null, "create", r),
    /different details/,
  );
  await entry("transaction", {}, a, "delete");
  assert.equal(await entry("transaction", p, null, "create", r), a);
  assert.equal(await balance(f.a), 0);
});
await test("Transfer principal cancels; only real costs reduce wealth", async () => {
  const f = await fixture();
  await tx(f, "income", 200, { fee: 2 });
  await tx(f, "expense", 100, { fee: 3 });
  await tx(f, "interest", 10, { fee: 1 });
  await tx(f, "fee", 5, { fee: 1 });
  await tr(f, 150, { fee: 4 });
  assert.equal(await balance(f.a), 944);
  assert.equal(await balance(f.b), 150);
  assert.equal((await balance(f.a)) + (await balance(f.b)), 1094);
});
await test("APP-02 transfer edit uses old effect and validates rollback", async () => {
  const f = await fixture();
  const id = await tr(f, 800);
  const p = {
    fromAccountId: f.a,
    toAccountId: f.b,
    amount: 800,
    fee: 0,
    date: today,
    description: "Only note changed",
  };
  await entry("transfer", p, id, "update");
  assert.equal(await balance(f.a), 200);
  await entry("transfer", { ...p, amount: 700 }, id, "update");
  assert.equal(await balance(f.a), 300);
  await tx(f, "expense", 600, { accountId: f.b });
  await rejects(() => entry("transfer", {}, id, "delete"), /negative/);
  assert.equal(await balance(f.b), 100);
});
await test("FIN-12 inactive accounts and category semantics match UI", async () => {
  const f = await fixture();
  await account({ is_active: false }, f.b, "update");
  await rejects(() => tr(f, 10), /Restore/);
  await rejects(() => tx(f, "expense", 1, { categoryId: f.incomeCat }), /matching category/);
  await rejects(() => tx(f, "expense", 1, { categoryId: null }), /Choose a category/);
  await account({ is_active: true }, f.b, "update");
  await tr(f, 10);
  assert.equal(await balance(f.b), 10);
});
await test("Anon financial RPC and private helper access denied", async () => {
  const f = await fixture();
  await rejects(() => q("select private.lock_member()"), /permission denied/);
  await role(null, "anon");
  await rejects(
    () => q("select public.mutate_entry('transaction','create','{}')"),
    /permission denied/,
  );
  await rejects(() => q("select * from public.accounts"), /permission denied/);
});
await test("Account opening validation and profile onboarding contract", async () => {
  const u = randomUUID();
  await q("insert into auth.users(id) values($1)", [u]);
  await provision(u);
  await rejects(() => q("select public.save_profile('New User',true)"), /first account/);
  await rejects(() => account({ name: "Bad", type: "bank", initial_balance: -1 }), /valid amount/);
  await account({ name: "First", type: "cash", initial_balance: 0, opening_date: today });
  await q("select public.save_profile('New User',true)");
  assert.equal(await scalar("select onboarding_completed from public.profiles"), true);
});
await test("RPC update transaction cannot move or delete spent money", async () => {
  const f = await fixture(0);
  const id = await tx(f, "income", 100);
  await tx(f, "expense", 80);
  await rejects(() => entry("transaction", {}, id, "delete"), /negative/);
  await rejects(
    () =>
      entry(
        "transaction",
        {
          accountId: f.b,
          type: "income",
          amount: 100,
          fee: 0,
          date: today,
          categoryId: f.incomeCat,
        },
        id,
        "update",
      ),
    /negative/,
  );
  assert.equal(await balance(f.a), 20);
});
if (process.env.PHASE_0_ONLY !== "1") {
  const { readTests } = await import("./database-reads.mjs");
  await readTests({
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
  });
}
for (const isolation of ["REPEATABLE READ", "SERIALIZABLE"])
  await test(`Financial writer rejects unsupported ${isolation} snapshots`, async () => {
    await db.exec(`SET TRANSACTION ISOLATION LEVEL ${isolation}`);
    await role(randomUUID());
    await rejects(
      () => q("select public.mutate_entry('transaction','create','{}')"),
      /read committed isolation/,
    );
  });
const { feeTests } = await import("./database-fees.mjs");
await feeTests({
  test,
  fixture,
  q,
  scalar,
  role,
  owner,
  account,
  entry,
  tx,
  tr,
  balance,
  rejects,
  today,
});
const { reconciliationTests } = await import("./database-reconciliation.mjs");
await reconciliationTests({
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
});
const { proTests } = await import("./database-pro.mjs");
await proTests({ test, fixture, q, scalar, role, owner, provision, account, rejects });
const { allocationTests } = await import("./database-allocation.mjs");
await allocationTests({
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
});
const { pocketTests } = await import("./database-pockets.mjs");
await pocketTests({ test, fixture, q, scalar, role, owner, provision, account, tx, tr, rejects });
const { permissionTests } = await import("./database-permissions.mjs");
await permissionTests({
  test,
  fixture,
  q,
  scalar,
  role,
  owner,
  provision,
  tx,
  account,
  entry,
  rejects,
  today,
});
if (pg) {
  const { concurrencyTests } = await import("./database-concurrency.mjs");
  await concurrencyTests({ Client, url, db, fixture, owner, today, results });
}
fs.mkdirSync(root + "/test-results", { recursive: true });
fs.writeFileSync(root + "/test-results/database.json", JSON.stringify(results, null, 2));
console.log(
  `${results.tests.filter((t) => t.status === "pass").length}/${results.tests.length} database cases passed; ${results.migrations.length} migrations applied.`,
);
if (pg) await pg.end();
else await wasm.close();
if (results.tests.some((t) => t.status === "fail")) process.exitCode = 1;
