import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
export async function permissionTests({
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
}) {
  await test("All financial relations deny direct INSERT UPDATE DELETE privileges to API roles", async () => {
    await fixture();
    await owner();
    for (const r of ["anon", "authenticated", "service_role"])
      for (const t of [
        "profiles",
        "accounts",
        "categories",
        "transactions",
        "transfers",
        "balance_adjustments",
        "account_fee_schedules",
        "fee_postings",
        "account_reconciliations",
        "money_profiles",
        "account_purposes",
        "pocket_moves",
      ])
        for (const op of ["INSERT", "UPDATE", "DELETE", "TRUNCATE"])
          assert.equal(
            await scalar("select has_table_privilege($1,$2,$3)", [r, "public." + t, op]),
            false,
            `${r}.${t}.${op}`,
          );
    for (const view of ["account_movements", "account_balances", "ledger_entries"]) {
      assert.equal(
        await scalar("select has_table_privilege('anon',$1,'SELECT')", ["public." + view]),
        false,
      );
      assert.equal(
        await scalar(
          "select 'security_invoker=true'=ANY(reloptions) from pg_class where oid=$1::regclass",
          ["public." + view],
        ),
        true,
      );
    }
  });
  await test("Trusted provisioning is replay-safe, audited and repairs missing profiles", async () => {
    const f = await fixture();
    await owner();
    await q("delete from public.profiles where user_id=$1", [f.u]);
    await role(null, "service_role");
    const ref = randomUUID();
    await q("select public.provision_access($1,'active',$2)", [f.u, ref]);
    await q("select public.provision_access($1,'active',$2)", [f.u, ref]);
    assert.equal(
      Number(
        await scalar("select count(*) from private.entitlement_events where reference=$1", [ref]),
      ),
      1,
    );
    await rejects(
      () => q("select public.provision_access($1,'inactive',$2)", [f.u, ref]),
      /already used/,
    );
    await role(f.u);
    assert.equal(await scalar("select access_status from public.profiles"), "active");
    await rejects(() => q("select * from private.financial_events"), /permission denied/);
  });
  await test("Legacy RPCs are removed; definer helpers cannot be executed by members", async () => {
    const f = await fixture();
    await owner();
    const names = [
      "create_transaction",
      "update_transaction",
      "delete_transaction",
      "create_transfer",
      "update_transfer",
      "delete_transfer",
      "assert_account_owned",
      "assert_category_allowed",
      "assert_non_negative",
    ];
    assert.equal(
      Number(
        await scalar(
          "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=ANY($1)",
          [names],
        ),
      ),
      0,
    );
    const helpers = await q(
      "select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname<>'has_access'",
    );
    for (const h of helpers)
      assert.equal(
        await scalar("select has_function_privilege('authenticated',$1,'EXECUTE')", [h.oid]),
        false,
        h.proname,
      );
    assert.equal(
      await scalar(
        "select has_function_privilege('authenticated','public.calc_account_balance(uuid)','EXECUTE')",
      ),
      false,
    );
    await role(f.u);
    await rejects(
      () => q("select public.calc_account_balance($1)", [f.other]),
      /permission denied/,
    );
  });
  await test("Ownership defense also rejects trusted raw cross-user imports", async () => {
    const f = await fixture();
    await owner();
    await rejects(
      () =>
        q(
          "insert into public.transactions(user_id,account_id,type,amount,transaction_date) values($1,$2,'income',1,$3)",
          [f.u, f.other, today],
        ),
      /not found|foreign key/,
    );
    await rejects(
      () =>
        q(
          "insert into public.transactions(user_id,account_id,type,amount,category_id,transaction_date) values($1,$2,'expense',1,$3,$4)",
          [f.u, f.a, f.foreignCat, today],
        ),
      /matching category/,
    );
  });
  await test("Money precision, fees, dates, correction reversals and history lock remain authoritative", async () => {
    const f = await fixture();
    const id = await tx(f, "income", "0.30", { fee: "0.10" });
    assert.equal(
      Number(
        await scalar("select balance from public.account_balances where account_id=$1", [f.a]),
      ),
      1000.2,
    );
    await entry("transaction", {}, id, "delete");
    await rejects(() => account({ initial_balance: 2000 }, f.a, "update"), /locked/);
    const a = await entry("adjustment", {
      accountId: f.a,
      amount: "-0.25",
      date: today,
      description: "Statement correction",
    });
    await rejects(() => entry("adjustment", {}, a, "delete"), /permanent/);
    await entry("adjustment", {
      accountId: f.a,
      amount: "0.25",
      date: today,
      description: "Reversing prior correction",
    });
    assert.equal(
      Number(
        await scalar("select balance from public.account_balances where account_id=$1", [f.a]),
      ),
      1000,
    );
  });
  await test("Income fees above principal reduce wealth without double counting", async () => {
    const f = await fixture();
    await tx(f, "income", "0.10", { fee: "0.20" });
    assert.equal(
      Number(
        await scalar("select balance from public.account_balances where account_id=$1", [f.a]),
      ),
      999.9,
    );
    const d = await scalar("select public.dashboard_summary($1,$2)", ["2026-01-01", today]);
    assert.equal(Number(d.income), 0.1);
    assert.equal(Number(d.fees), 0.2);
    assert.equal(Number(d.operating_change), -0.1);
    assert.equal(Number(d.reconciliation_gap), 0);
  });
}
