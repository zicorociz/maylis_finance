import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
/** Step 3 contract: Lifetime Pro entitlement enforced in PostgreSQL. PGlite proves the
 * SQL contract only; it is not proof of hosted Supabase or native multi-session behaviour. */
export async function proTests({
  test,
  fixture,
  q,
  scalar,
  role,
  owner,
  provision,
  account,
  rejects,
}) {
  const freeUser = async () => {
    const u = randomUUID();
    await owner();
    await q("insert into auth.users(id,email) values($1,$2)", [u, `free-${u}@example.invalid`]);
    await provision(u, "active", "free");
    return u;
  };
  const acct = (name) =>
    account({ name, type: "bank", initial_balance: 0, opening_date: "2026-01-01" });
  const grant = async (u, ref, source) => {
    await owner();
    await role(null, "service_role");
    const rows = await q("select public.grant_pro($1,$2,$3)", [u, ref, source ?? "payment"]);
    await owner();
    await role(u);
    return rows;
  };
  const plan = async (u) => {
    await owner();
    const value = await scalar("select plan from public.profiles where user_id=$1", [u]);
    await role(u);
    return value;
  };

  await test("PRO-01 new members start on Free and cannot change their own plan", async () => {
    const u = await freeUser();
    assert.equal(await plan(u), "free");
    await rejects(
      () => q("update public.profiles set plan='pro' where user_id=$1", [u]),
      /permission denied/,
    );
    await rejects(
      () => q("select public.grant_pro($1,'self-grant-1','manual')", [u]),
      /permission denied/,
    );
    await rejects(() => q("select * from private.plan_grants"), /permission denied/);
    assert.equal(await plan(u), "free");
  });

  await test("PRO-02 Free allows exactly 3 accounts, archived ones count, deleting frees a slot", async () => {
    const u = await freeUser();
    await acct("A");
    await acct("B");
    const c = await acct("C");
    await rejects(() => acct("D"), /Free plan allows up to 3 accounts/);
    await q("select public.manage_account('update',$1,$2,null)", [
      JSON.stringify({ is_active: false }),
      c,
    ]);
    await rejects(() => acct("D"), /Free plan allows up to 3 accounts/);
    await q("select public.manage_account('delete','{}',$1,null)", [c]);
    await acct("D");
    assert.equal(
      Number(await scalar("select count(*) from public.accounts where user_id=$1", [u])),
      3,
    );
  });

  await test("PRO-03 grant_pro unlocks unlimited accounts and is idempotent per reference", async () => {
    const u = await freeUser();
    await acct("A");
    await acct("B");
    await acct("C");
    await grant(u, "midtrans:order-1");
    assert.equal(await plan(u), "pro");
    await acct("D");
    await acct("E");
    await grant(u, "midtrans:order-1");
    await owner();
    assert.equal(
      Number(
        await scalar("select count(*) from private.plan_grants where reference='midtrans:order-1'"),
      ),
      1,
    );
  });

  await test("PRO-04 a grant reference cannot be reused for another member; bad input is rejected", async () => {
    const u = await freeUser();
    const v = await freeUser();
    await grant(u, "midtrans:order-2");
    await rejects(() => grant(v, "midtrans:order-2"), /already used/);
    assert.equal(await plan(v), "free");
    await rejects(() => grant(v, "x"), /Invalid plan grant/);
    await rejects(() => grant(v, "midtrans:order-3", "grandfather"), /Invalid plan grant/);
    await rejects(() => grant(randomUUID(), "midtrans:order-4"), /Unknown user/);
  });

  await test("PRO-05 automatic admin-fee schedules are Pro only", async () => {
    const u = await freeUser();
    const a = await acct("A");
    const create = () =>
      scalar("select public.manage_fee_schedule('create',$1,null,$2)", [
        JSON.stringify({ accountId: a, amount: 10, dayOfMonth: 1, label: "Admin" }),
        randomUUID(),
      ]);
    await rejects(create, /Lifetime Pro feature/);
    await grant(u, "midtrans:order-5");
    assert.ok(await create());
  });

  await test("PRO-06 the leak report is locked to the current-month total on Free, full on Pro", async () => {
    const u = await freeUser();
    await acct("A");
    const free = await scalar(
      "select public.fee_leak_report('2026-01-01',public.book_today(),null)",
    );
    assert.equal(free.locked, true);
    assert.deepEqual(free.by_bank, []);
    assert.deepEqual(free.by_kind, []);
    assert.equal(free.projection, null);
    assert.equal(free.total, "0");
    await grant(u, "midtrans:order-6");
    const pro = await scalar(
      "select public.fee_leak_report('2026-01-01',public.book_today(),null)",
    );
    assert.equal(pro.locked, false);
    assert.ok(pro.projection);
    await rejects(
      () => scalar("select private.fee_leak_report('2026-01-01',public.book_today(),null)"),
      /permission denied/,
    );
  });

  await test("PRO-07 Pro members are unaffected by the Free limits (fixture users are Pro)", async () => {
    const f = await fixture();
    await role(f.u);
    await acct("X");
    await acct("Y");
    assert.equal(await plan(f.u), "pro");
  });
}
