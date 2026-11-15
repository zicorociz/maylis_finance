import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
/** Native PostgreSQL only. Two real connections; the first deliberately holds
 * the member row lock while the second RPC is submitted. No timing-only success test. */
export async function concurrencyTests({ Client, url, db, fixture, owner, today, results }) {
  async function run(name, fn) {
    try {
      await fn();
      results.tests.push({ name, status: "pass" });
      console.log("PASS", name);
    } catch (e) {
      results.tests.push({ name, status: "fail", message: e.message });
      console.error("FAIL", name, e.message);
    }
  }
  async function setup() {
    await db.exec("BEGIN");
    await owner();
    const f = await fixture(100);
    await db.exec("COMMIT");
    const a = new Client({ connectionString: url }),
      b = new Client({ connectionString: url });
    await a.connect();
    await b.connect();
    for (const c of [a, b]) {
      await c.query("BEGIN");
      await c.query("SET LOCAL ROLE authenticated");
      await c.query("select set_config('request.jwt.claim.sub',$1,true)", [f.u]);
      await c.query("set local statement_timeout='10s'");
    }
    return { f, a, b };
  }
  const sql = "select public.mutate_entry('transaction','create',$1,null,$2) id";
  await run(
    "FIN-04 native concurrent spending serializes: exactly one debit succeeds",
    async () => {
      const { f, a, b } = await setup();
      try {
        const p = JSON.stringify({
          accountId: f.a,
          type: "expense",
          amount: 80,
          fee: 0,
          categoryId: f.cat,
          date: today,
        });
        await a.query(sql, [p, randomUUID()]);
        const second = b.query(sql, [p, randomUUID()]).then(
          (r) => ({ r }),
          (error) => ({ error }),
        );
        await a.query("COMMIT");
        const r = await second;
        assert.ok(r.error);
        assert.match(r.error.message, /negative/);
        await b.query("ROLLBACK");
        const balance = await db.query(
          "select sum(delta)::text n from public.account_movements where account_id=$1",
          [f.a],
        );
        assert.equal(Number(balance.rows[0].n), 20);
      } finally {
        await a.end();
        await b.end();
      }
    },
  );
  await run(
    "FIN-09 native simultaneous identical requests create one financial effect",
    async () => {
      const { f, a, b } = await setup();
      try {
        const key = randomUUID(),
          p = JSON.stringify({
            accountId: f.a,
            type: "income",
            amount: 10,
            fee: 0,
            categoryId: f.incomeCat,
            date: today,
          });
        const first = await a.query(sql, [p, key]);
        const second = b.query(sql, [p, key]);
        await a.query("COMMIT");
        const result = await second;
        await b.query("COMMIT");
        assert.equal(first.rows[0].id, result.rows[0].id);
        const n = await db.query(
          "select sum(delta)::text n from public.account_movements where account_id=$1",
          [f.a],
        );
        assert.equal(Number(n.rows[0].n), 110);
      } finally {
        await a.end();
        await b.end();
      }
    },
  );
  results.concurrency = "executed on two native PostgreSQL connections";
}
