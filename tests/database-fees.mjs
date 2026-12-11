import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
/** Step 1 bank-cost contract: monthly admin fees, transfer fee channels and
 * fee-paying accounts, and withholding tax on interest. */
export async function feeTests({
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
}) {
  const thisMonth = today.slice(0, 8) + "01";
  const addMonths = (first, n) => {
    const d = new Date(first + "T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() + n);
    return d.toISOString().slice(0, 10);
  };
  const lastDay = (first) =>
    new Date(Date.parse(addMonths(first, 1) + "T00:00:00Z") - 86400000).getUTCDate();
  const schedule = (p, id = null, action = "create", request = randomUUID()) =>
    scalar("select public.manage_fee_schedule($1,$2,$3,$4)", [
      action,
      JSON.stringify(p),
      id,
      request,
    ]);
  const post = () => scalar("select public.post_due_fees()");
  const skip = (s, period) => q("select public.skip_fee_posting($1,$2)", [s, period]);
  const startOf = (s) =>
    scalar("select effective_from::text from public.account_fee_schedules where id=$1", [s]);
  const count = async (sql, p = []) => Number(await scalar(sql, p));
  const summary = () => scalar("select public.dashboard_summary($1,$2)", ["2026-01-01", today]);
  async function asOwner(fn, u) {
    await owner();
    await fn();
    await role(u);
  }

  await test("FEE-01 a passed charge day starts next month; opting in books this month exactly once", async () => {
    const f = await fixture();
    const later = await schedule({ accountId: f.a, amount: 10, dayOfMonth: 1, label: "Admin BCA" });
    assert.equal(await startOf(later), addMonths(thisMonth, 1));
    assert.equal((await post()).posted.length, 0);
    assert.equal(await balance(f.a), 1000);
    if (Number(today.slice(8)) < lastDay(thisMonth)) {
      const ahead = await schedule({ accountId: f.a, amount: 10, dayOfMonth: 31 });
      assert.equal(await startOf(ahead), thisMonth);
    }
    const now = await schedule({ accountId: f.a, amount: 10, dayOfMonth: 1, startThisMonth: true });
    assert.equal(await startOf(now), thisMonth);
    const first = await post();
    assert.equal(first.posted.length, 1);
    assert.equal(first.posted[0].date, thisMonth);
    assert.equal(await balance(f.a), 990);
    for (let i = 0; i < 3; i++) assert.equal((await post()).posted.length, 0);
    assert.equal(await balance(f.a), 990);
    assert.equal(
      await count("select count(*) from public.transactions where schedule_id=$1", [now]),
      1,
    );
    const row = (
      await q(
        "select type,category_id is not null c from public.transactions where schedule_id=$1",
        [now],
      )
    )[0];
    assert.equal(row.type, "fee");
    assert.equal(row.c, true);
    assert.equal(Number((await summary()).fee_breakdown.bank_fees), 10);
  });

  await test("FEE-02 day 31 lands on the last day of short months; catch-up never books future days", async () => {
    const f = await fixture();
    const s = await schedule({ accountId: f.a, amount: 10, dayOfMonth: 31 });
    await asOwner(
      () =>
        q("update public.account_fee_schedules set effective_from='2026-01-01' where id=$1", [s]),
      f.u,
    );
    const r = await post();
    let expected = 0;
    for (let m = "2026-01-01"; m <= thisMonth; m = addMonths(m, 1)) {
      const due = m.slice(0, 8) + String(lastDay(m)).padStart(2, "0");
      if (due <= today) expected++;
    }
    assert.equal(r.posted.length, expected);
    assert.ok(r.posted.every((p) => p.date <= today));
    assert.equal(r.posted.find((p) => p.period === "2026-02-01").date, "2026-02-28");
    assert.equal(r.posted.find((p) => p.period === "2026-04-01").date, "2026-04-30");
    assert.equal((await post()).posted.length, 0);
    assert.equal(await balance(f.a), 1000 - 10 * expected);
  });

  await test("FEE-03 deleting or skipping a booked fee closes that month for good", async () => {
    const f = await fixture();
    const s = await schedule({ accountId: f.a, amount: 10, dayOfMonth: 1, startThisMonth: true });
    const id = (await post()).posted[0].transactionId;
    await entry("transaction", {}, id, "delete");
    assert.equal(await balance(f.a), 1000);
    assert.equal(
      await scalar("select status from public.fee_postings where schedule_id=$1", [s]),
      "skipped",
    );
    assert.equal((await post()).posted.length, 0);
    assert.equal(await balance(f.a), 1000);

    const s2 = await schedule({ accountId: f.a, amount: 7, dayOfMonth: 1, startThisMonth: true });
    assert.equal((await post()).posted.length, 1);
    assert.equal(await balance(f.a), 993);
    await skip(s2, thisMonth);
    await skip(s2, thisMonth);
    assert.equal(await balance(f.a), 1000);
    assert.equal(
      await count("select count(*) from public.transactions where schedule_id=$1", [s2]),
      0,
    );
    assert.equal((await post()).posted.length, 0);
    await rejects(() => skip(s2, addMonths(thisMonth, 1)), /up to this month/);
    await rejects(() => skip(s2, thisMonth.slice(0, 8) + "02"), /up to this month/);
  });

  await test("FEE-04 a month is waived when the balance meets the minimum", async () => {
    const f = await fixture();
    const s = await schedule({
      accountId: f.a,
      amount: 10,
      dayOfMonth: 1,
      startThisMonth: true,
      waiveMinBalance: 500,
    });
    const r = await post();
    assert.equal(r.waived.length, 1);
    assert.equal(r.posted.length, 0);
    assert.equal(await balance(f.a), 1000);
    assert.equal(
      await scalar("select status from public.fee_postings where schedule_id=$1", [s]),
      "waived",
    );
    await schedule({
      accountId: f.a,
      amount: 10,
      dayOfMonth: 1,
      startThisMonth: true,
      waiveMinBalance: 5000,
    });
    assert.equal((await post()).posted.length, 1);
    assert.equal(await balance(f.a), 990);
  });

  await test("FEE-05 a fee that would overdraw is reported, books nothing and can be skipped", async () => {
    const f = await fixture(0);
    const s = await schedule({ accountId: f.a, amount: 10, dayOfMonth: 1, startThisMonth: true });
    for (let i = 0; i < 2; i++) {
      const r = await post();
      assert.equal(r.posted.length, 0);
      assert.equal(r.needs_attention.length, 1);
      assert.equal(r.needs_attention[0].reason, "insufficient_balance");
      assert.equal(r.needs_attention[0].scheduleId, s);
    }
    assert.equal(
      await count("select count(*) from public.transactions where schedule_id=$1", [s]),
      0,
    );
    assert.equal(
      await count("select count(*) from public.fee_postings where schedule_id=$1", [s]),
      0,
    );
    await skip(s, thisMonth);
    assert.equal((await post()).needs_attention.length, 0);
    assert.equal(await balance(f.a), 0);
  });

  await test("FEE-06 reactivating a schedule or restoring an account never back-charges", async () => {
    const f = await fixture();
    const s = await schedule({ accountId: f.a, amount: 10, dayOfMonth: 1 });
    await schedule({}, s, "deactivate");
    await asOwner(
      () =>
        q("update public.account_fee_schedules set effective_from='2026-01-01' where id=$1", [s]),
      f.u,
    );
    assert.equal((await post()).posted.length, 0);
    await schedule({ isActive: true }, s, "update");
    assert.equal(await startOf(s), addMonths(thisMonth, 1));

    const s2 = await schedule({ accountId: f.b, amount: 10, dayOfMonth: 1 });
    await asOwner(
      () =>
        q("update public.account_fee_schedules set effective_from='2026-01-01' where id=$1", [s2]),
      f.u,
    );
    await account({ is_active: false }, f.b, "update");
    assert.equal((await post()).posted.length, 0);
    await account({ is_active: true }, f.b, "update");
    assert.equal(await startOf(s2), addMonths(thisMonth, 1));
    assert.equal((await post()).posted.length, 0);
    assert.equal(await balance(f.a), 1000);
  });

  await test("FEE-07 transfer fee channel and fee-paying account stay atomic through edit and delete", async () => {
    const f = await fixture();
    const c = await account({
      name: "Jago",
      type: "bank",
      initial_balance: 100,
      opening_date: "2026-01-01",
    });
    const id = await tr(f, 300, { fee: "6.50", feeKind: "online", feeAccountId: c });
    assert.deepEqual(
      (await q("select fee_kind,fee_account_id from public.transfers where id=$1", [id]))[0],
      { fee_kind: "online", fee_account_id: c },
    );
    assert.equal(await balance(f.a), 700);
    assert.equal(await balance(f.b), 300);
    assert.equal(await balance(c), 93.5);
    assert.equal(
      Number(
        await scalar("select transfer_fee_total from public.account_balances where account_id=$1", [
          c,
        ]),
      ),
      6.5,
    );
    const page = await scalar("select public.ledger_page(10,null,$1)", [c]);
    assert.equal(page.entries.length, 1);
    assert.equal(page.entries[0].feeKind, "online");
    assert.equal(page.entries[0].feeAccountId, c);
    let d = await summary();
    assert.equal(d.fee_by_kind.online, "6.50");
    assert.equal(Number(d.reconciliation_gap), 0);

    const p = { fromAccountId: f.a, toAccountId: f.b, amount: 300, date: today };
    await entry("transfer", { ...p, fee: "2.50", feeKind: "bi_fast" }, id, "update");
    assert.equal(await balance(f.a), 697.5);
    assert.equal(await balance(c), 100);
    await entry(
      "transfer",
      { ...p, fee: "2.50", feeKind: "bi_fast", feeAccountId: f.a },
      id,
      "update",
    );
    assert.equal(
      await scalar("select fee_account_id from public.transfers where id=$1", [id]),
      null,
    );
    await entry("transfer", {}, id, "delete");
    assert.equal(await balance(f.a), 1000);
    assert.equal(await balance(f.b), 0);
    assert.equal(await balance(c), 100);

    const legacy = await tr(f, 10, { fee: 1 });
    const free = await tr(f, 10, { fee: 0, feeKind: "bi_fast" });
    assert.equal(
      await scalar("select fee_kind from public.transfers where id=$1", [legacy]),
      "other",
    );
    assert.equal(await scalar("select fee_kind from public.transfers where id=$1", [free]), null);
    await rejects(() => tr(f, 10, { fee: 1, feeKind: "teleport" }), /valid fee type/);
    await rejects(() => tr(f, 10, { fee: 1, feeAccountId: f.other }), /not found/);
    await rejects(() => tr(f, 10, { fee: 150, feeKind: "other", feeAccountId: c }), /negative/);
    assert.equal(await balance(c), 100);
    d = await summary();
    assert.equal(Number(d.reconciliation_gap), 0);
    assert.equal(Number(d.fee_breakdown.transfer_fees), 1);
  });

  await test("FEE-08 interest withholding tax reduces balance but is never a bank fee", async () => {
    const f = await fixture();
    const id = await tx(f, "interest", 100, { tax: 20 });
    assert.equal(await balance(f.a), 1080);
    const d = await summary();
    assert.equal(Number(d.interest), 100);
    assert.equal(Number(d.interest_tax), 20);
    assert.equal(Number(d.fees), 0);
    assert.equal(Number(d.operating_change), 80);
    assert.equal(Number(d.reconciliation_gap), 0);
    assert.equal(
      Number(
        await scalar("select tax_total from public.account_balances where account_id=$1", [f.a]),
      ),
      20,
    );
    const page = await scalar("select public.ledger_page(10,null,$1)", [f.a]);
    assert.equal(Number(page.entries[0].tax), 20);
    await rejects(() => tx(f, "expense", 10, { tax: 1 }), /withholding tax/);
    await rejects(() => tx(f, "interest", 10, { tax: "0.001" }), /valid amount/);
    await entry(
      "transaction",
      { accountId: f.a, type: "interest", amount: 100, fee: 0, date: today, categoryId: null },
      id,
      "update",
    );
    assert.equal(await balance(f.a), 1100);
  });

  await test("FEE-09 fee schedules are private, validated and only writable through RPC", async () => {
    const f = await fixture();
    const request = randomUUID();
    const p = { accountId: f.a, amount: 10, dayOfMonth: 5 };
    const s = await schedule(p, null, "create", request);
    assert.equal(await schedule(p, null, "create", request), s);
    await rejects(() => schedule({ ...p, amount: 0 }), /valid amount/);
    await rejects(() => schedule({ ...p, dayOfMonth: 32 }), /charge day/);
    await rejects(() => schedule({ ...p, accountId: f.other }), /not found/);
    await rejects(
      () =>
        q(
          "insert into public.account_fee_schedules(user_id,account_id,label,amount,day_of_month,effective_from) values($1,$2,'x',1,1,$3)",
          [f.u, f.a, thisMonth],
        ),
      /permission denied/,
    );
    await rejects(() => q("delete from public.fee_postings"), /permission denied/);
    await role(f.v);
    assert.equal((await q("select * from public.account_fee_schedules")).length, 0);
    await rejects(() => skip(s, thisMonth), /not found/);
    await rejects(() => schedule({ amount: 1 }, s, "update"), /not found/);
    await role(null, "anon");
    await rejects(() => q("select public.post_due_fees()"), /permission denied/);
  });
}
