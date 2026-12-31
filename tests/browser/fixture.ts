import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Browser, BrowserContext, Page } from "@playwright/test";
const uid = "11111111-1111-4111-8111-111111111111";
export type FixtureOptions = {
  anonymous?: boolean;
  pending?: boolean;
  inactive?: boolean;
  missingProfile?: boolean;
  profileError?: boolean;
  dashboardError?: boolean;
  loginError?: boolean;
  accountsError?: boolean;
  empty?: boolean;
  onboarding?: boolean;
  slowAccounts?: boolean;
  /** Members are Lifetime Pro unless a test says Free (the default for real new signups). */
  plan?: "free" | "pro";
  /** UI language stored in the browser; the suite runs in English unless a test says otherwise. */
  lang?: "id" | "en";
  theme?: "light" | "dark";
};
export async function fixture(browser: Browser, options: FixtureOptions = {}) {
  const db = new PGlite();
  await db.exec(
    `CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb,email_confirmed_at timestamptz);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;GRANT USAGE ON SCHEMA public,auth TO authenticated,anon,service_role;`,
  );
  for (const f of fs.readdirSync("supabase/migrations").sort())
    await db.exec(fs.readFileSync("supabase/migrations/" + f, "utf8"));
  const scalar = async (sql: string, params: unknown[] = []) =>
    Object.values((await db.query(sql, params)).rows[0] as Record<string, unknown>)[0];
  await db.query(
    "insert into auth.users(id,email,raw_user_meta_data) values($1,'alya@example.invalid','{\"full_name\":\"Alya\"}')",
    [uid],
  );
  await db.query("select public.provision_access($1,'active','synthetic-fixture')", [uid]);
  if (options.plan !== "free")
    await db.query("select public.grant_pro($1,'synthetic-fixture-pro')", [uid]);
  await db.exec("BEGIN");
  await db.exec("SET LOCAL ROLE authenticated");
  await db.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
  const today = String(await scalar("select public.book_today()::text"));
  const day = (n: number) => {
    const d = new Date(today + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString().slice(0, 10);
  };
  const account = async (name: string, type: string, balance: number, institution: string) =>
    String(
      await scalar("select public.manage_account('create',$1,null,$2)", [
        JSON.stringify({
          name,
          type,
          initial_balance: balance,
          opening_date: "2026-01-01",
          institution_name: institution,
        }),
        randomUUID(),
      ]),
    );
  const cats = (
    await db.query<{ id: string; name: string }>("select id,name from public.categories")
  ).rows;
  const cat = (name: string) => cats.find((c) => c.name === name)!.id;
  const tx = async (
    a: string,
    type: string,
    amount: number,
    name: string,
    n: number,
    description: string,
    fee = 0,
  ) =>
    String(
      await scalar("select public.mutate_entry('transaction','create',$1,null,$2)", [
        JSON.stringify({
          accountId: a,
          type,
          amount,
          fee,
          categoryId: cat(name),
          date: day(n),
          description,
        }),
        randomUUID(),
      ]),
    );
  const ids: { a?: string; b?: string; c?: string; transfer?: string } = {};
  if (!options.empty) {
    ids.a = await account("Everyday", "bank", 4_000_000, "Jago");
    ids.b = await account("Rainy day", "bank", 3_500_000, "BCA");
    ids.c = await account("Pocket money", "cash", 200_000, "Cash");
    await tx(ids.a, "income", 5_000_000, "Salary", 15, "September salary");
    await tx(ids.a, "expense", 75_000, "Food", 1, "Lunch with friends");
    await tx(ids.b, "expense", 450_000, "Shopping", 4, "A pair of everyday sneakers");
    await tx(ids.a, "interest", 12_500, "Interest", 3, "Monthly interest");
    ids.transfer = String(
      await scalar("select public.mutate_entry('transfer','create',$1,null,$2)", [
        JSON.stringify({
          fromAccountId: ids.a,
          toAccountId: ids.c,
          amount: 400_000,
          fee: 2500,
          date: day(8),
          description: "Weekly cash top-up",
        }),
        randomUUID(),
      ]),
    );
    await tx(ids.c, "expense", 35_000, "Transportation", 0, "Ride home");
  }
  if (!options.onboarding)
    await db.exec("RESET ROLE;UPDATE public.profiles SET onboarding_completed=true");
  await db.exec("COMMIT");
  if (options.pending || options.inactive)
    await db.query("select public.provision_access($1,$2,$3)", [
      uid,
      options.pending ? "pending" : "inactive",
      randomUUID(),
    ]);
  if (options.missingProfile) await db.query("delete from public.profiles where user_id=$1", [uid]);
  const user = {
    id: uid,
    aud: "authenticated",
    role: "authenticated",
    email: "alya@example.invalid",
    email_confirmed_at: "2026-01-01T00:00:00Z",
    user_metadata: { full_name: "Alya" },
    app_metadata: { provider: "email", providers: ["email"] },
    identities: [],
    created_at: "2026-01-01T00:00:00Z",
  };
  const token = [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
    Buffer.from(
      JSON.stringify({ sub: uid, aud: "authenticated", role: "authenticated", exp: 4102444800 }),
    ).toString("base64url"),
    "synthetic-signature",
  ].join(".");
  const session = {
    access_token: token,
    refresh_token: "synthetic-refresh",
    token_type: "bearer",
    expires_at: 4102444800,
    expires_in: 86400,
    user,
  };
  const context = await browser.newContext({ viewport: { width: 1440, height: 1050 } });
  await context.addInitScript((lang) => {
    if (location.origin === "http://127.0.0.1:4173") localStorage.setItem("maylis_lang", lang);
  }, options.lang ?? "en");
  if (options.theme)
    await context.addInitScript((theme) => {
      if (location.origin === "http://127.0.0.1:4173" && !localStorage.getItem("maylis_theme"))
        localStorage.setItem("maylis_theme", theme);
    }, options.theme);
  if (!options.anonymous)
    await context.addInitScript((s) => {
      if (location.origin === "http://127.0.0.1:4173")
        localStorage.setItem("sb-maylis-fixture-auth-token", JSON.stringify(s));
    }, session);
  const requests: { path: string; method: string; body: unknown }[] = [];
  const unexpected: string[] = [];
  let queue: Promise<unknown> = Promise.resolve();
  async function asUser<T>(fn: () => Promise<T>) {
    const task = queue.then(async () => {
      await db.exec("BEGIN");
      try {
        await db.exec("SET LOCAL ROLE authenticated");
        await db.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
        const result = await fn();
        await db.exec("COMMIT");
        return result;
      } catch (e) {
        await db.exec("ROLLBACK");
        throw e;
      }
    });
    queue = task.catch(() => {});
    return task;
  }
  await context.route("**/*", async (route) => {
    const r = route.request(),
      url = new URL(r.url());
    if (url.origin === "http://127.0.0.1:4173") return route.continue();
    if (url.origin !== "https://maylis-fixture.supabase.co") return route.abort();
    const body = r.method() === "GET" || r.method() === "HEAD" ? null : r.postDataJSON();
    requests.push({ path: url.pathname, method: r.method(), body });
    let data: unknown = null,
      status = 200;
    try {
      if (url.pathname === "/auth/v1/user") data = user;
      else if (url.pathname === "/auth/v1/token") {
        if (options.loginError) {
          status = 400;
          data = { error: "invalid_grant", error_description: "Invalid login credentials" };
        } else data = session;
      } else if (url.pathname === "/auth/v1/signup") data = { user, session: null };
      else if (url.pathname === "/auth/v1/verify") {
        // Synthetic email code: only 123456 verifies the signup.
        if ((body as { token?: string } | null)?.token === "123456") data = session;
        else {
          status = 403;
          data = {
            code: 403,
            error_code: "otp_expired",
            msg: "Token has expired or is invalid",
          };
        }
      } else if (url.pathname === "/auth/v1/resend") data = {};
      else if (url.pathname === "/auth/v1/recover") data = {};
      else if (url.pathname === "/auth/v1/logout") {
        status = 204;
        data = "";
      } else if (url.pathname === "/functions/v1/create-checkout") {
        data = { redirect_url: "https://checkout.example.invalid/pay" };
      } else if (url.pathname === "/rest/v1/profiles") {
        if (options.profileError) throw new Error("Simulated profile connection failure");
        data = await asUser(
          async () => (await db.query("select * from public.profiles")).rows[0] ?? null,
        );
      } else if (url.pathname.startsWith("/rest/v1/rpc/")) {
        const fn = url.pathname.split("/").at(-1)!;
        const allowed: Record<string, string[]> = {
          dashboard_summary: ["p_from", "p_to"],
          ledger_page: [
            "p_limit",
            "p_cursor",
            "p_account_id",
            "p_type",
            "p_category_id",
            "p_from",
            "p_to",
            "p_search",
          ],
          mutate_entry: ["p_kind", "p_action", "p_payload", "p_id", "p_request_id"],
          manage_account: ["p_action", "p_payload", "p_id", "p_request_id"],
          save_profile: ["p_full_name", "p_complete_onboarding"],
          manage_category: ["p_action", "p_name", "p_type", "p_id"],
          post_due_fees: [],
          manage_fee_schedule: ["p_action", "p_payload", "p_id", "p_request_id"],
          skip_fee_posting: ["p_schedule_id", "p_period"],
          reconcile_account: [
            "p_account_id",
            "p_date",
            "p_statement_balance",
            "p_note",
            "p_request_id",
            "p_expected_computed",
          ],
          account_balance_as_of: ["p_account_id", "p_date"],
          fee_leak_report: ["p_from", "p_through", "p_account_id"],
          pocket_summary: [],
          set_pockets: [
            "p_emergency",
            "p_savings",
            "p_expected_emergency",
            "p_expected_savings",
            "p_request_id",
          ],
          save_money_profile: ["p_payload"],
        };
        if (!(fn in allowed) || Object.keys(body ?? {}).some((k) => !allowed[fn]!.includes(k)))
          throw new Error("Unexpected RPC");
        if (fn === "dashboard_summary" && options.dashboardError)
          throw new Error("Simulated unavailable dashboard");
        const entries = Object.entries(body ?? {});
        data = await asUser(() =>
          scalar(
            `select public.${fn}(${entries.map(([key], i) => `${key}=>$${i + 1}${RPC_CASTS[key] ?? ""}`).join(",")})`,
            entries.map(([, v]) => (typeof v === "object" && v !== null ? JSON.stringify(v) : v)),
          ),
        );
      } else {
        const table = url.pathname.split("/").at(-1)!;
        const readable = [
          "account_balances",
          "accounts",
          "categories",
          "account_reconciliation_status",
          "account_reconciliations",
          "account_fee_schedules",
        ];
        if (!readable.includes(table) || r.method() !== "GET")
          throw new Error("Unexpected REST request");
        if (options.accountsError && table === "account_balances")
          throw new Error("Simulated unavailable accounts");
        if (options.slowAccounts && table === "account_balances")
          await new Promise((resolve) => setTimeout(resolve, 600));
        // PostgREST-style eq filters, order and limit on plain column names.
        const clauses: string[] = [],
          params: unknown[] = [];
        for (const [key, value] of url.searchParams)
          if (/^[a-z_]+$/.test(key) && value.startsWith("eq.")) {
            params.push(value.slice(3));
            clauses.push(`${key}=$${params.length}`);
          }
        const order = (url.searchParams.get("order") ?? "")
          .split(",")
          .filter((part) => /^[a-z_]+\.(asc|desc)$/.test(part))
          .map((part) => part.replace(".", " "))
          .join(",");
        const limit = Number(url.searchParams.get("limit") ?? "");
        let rows = await asUser(async () =>
          (
            await db.query<{ record: Record<string, unknown> }>(
              `select row_to_json(r) as record from (select * from public.${table}${clauses.length ? " where " + clauses.join(" and ") : ""}${order ? " order by " + order : ""}${Number.isInteger(limit) && limit > 0 ? " limit " + limit : ""}) r`,
              params,
            )
          ).rows.map((row) => row.record),
        );
        if (table === "categories")
          rows = rows.sort((a, b) =>
            String((a as { name: string }).name).localeCompare(
              String((b as { name: string }).name),
            ),
          );
        data = r.headers()["accept"]?.includes("vnd.pgrst.object") ? (rows[0] ?? null) : rows;
      }
    } catch (e) {
      status = 400;
      const message = e instanceof Error ? e.message : "Fixture error";
      data = { message, code: "P0001" };
      if (message.startsWith("Unexpected")) unexpected.push(url.pathname);
    }
    await route.fulfill({
      status,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: status === 204 ? "" : JSON.stringify(data),
    });
  });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  return {
    context,
    page,
    db,
    ids,
    requests,
    unexpected,
    pageErrors,
    today,
    uid,
    asUser,
    close: async () => {
      await context.close();
      await queue;
      await db.close();
    },
  };
}
// Untyped bind parameters cannot resolve overloads when optional arguments are omitted.
const RPC_CASTS: Record<string, string> = {
  p_account_id: "::uuid",
  p_request_id: "::uuid",
  p_date: "::date",
  p_statement_balance: "::numeric",
  p_expected_computed: "::numeric",
  p_note: "::text",
  p_emergency: "::numeric",
  p_savings: "::numeric",
  p_expected_emergency: "::numeric",
  p_expected_savings: "::numeric",
};

export async function screenshot(page: Page, name: string) {
  fs.mkdirSync("test-results/screenshots", { recursive: true });
  // A full-page picture never scrolls, so show what is still waiting to be revealed.
  await page.evaluate(() =>
    document
      .querySelectorAll("[data-reveal]")
      .forEach((el) => el.setAttribute("data-reveal", "done")),
  );
  await page.screenshot({
    path: `test-results/screenshots/${name}.png`,
    fullPage: !name.includes("mobile"),
  });
}

/** Opens the full report from the home screen. */
export async function openDashboard(page: Page) {
  await page.getByTestId("hub-open-dashboard").click();
  // The URL changes before the page does, and both pages share some buttons.
  await page.locator('main a[href="/app"]').waitFor();
  await page.getByTestId("home-hero").waitFor({ state: "detached" });
}
