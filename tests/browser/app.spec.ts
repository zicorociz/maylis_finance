import { test, expect } from "@playwright/test";
import { fixture, openDashboard, screenshot } from "./fixture";

test("Public login and unauthenticated guard", async ({ browser }) => {
  const f = await fixture(browser, { anonymous: true });
  try {
    await f.page.goto("/login");
    await expect(f.page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    await screenshot(f.page, "login");
    await f.page.goto("/app");
    await expect(f.page).toHaveURL(/\/login$/);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});
test("Pending access has honest activation and recovery actions", async ({ browser }) => {
  const f = await fixture(browser, { pending: true });
  try {
    await f.page.goto("/app");
    await expect(f.page.getByRole("heading", { name: "Your access is pending" })).toBeVisible();
    await expect(f.page.getByRole("button", { name: "Refresh access" })).toBeVisible();
    expect(f.requests.some((r) => r.path.endsWith("dashboard_summary"))).toBe(false);
    await screenshot(f.page, "pending-access");
  } finally {
    await f.close();
  }
});
test("Missing profile offers recovery instead of an endless loader", async ({ browser }) => {
  const f = await fixture(browser, { missingProfile: true });
  try {
    await f.page.goto("/app");
    await expect(f.page.getByRole("heading", { name: "Let’s recover your profile" })).toBeVisible();
    await screenshot(f.page, "missing-profile");
  } finally {
    await f.close();
  }
});
test("Desktop dashboard renders real local SQL results", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.page.goto("/app");
    await openDashboard(f.page);
    await expect(f.page.getByTestId("total-wealth")).toHaveText("Rp12.150.000");
    await expect(f.page.getByText("Balances and recorded flows agree.")).toBeVisible();
    await screenshot(f.page, "dashboard-desktop");
    expect(f.unexpected).toEqual([]);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});
test("Mobile dashboard and entry dialog fit 320 375 390 430 pixels", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    for (const width of [320, 375, 390, 430]) {
      await f.page.setViewportSize({ width, height: 844 });
      await f.page.goto("/app");
      const hubAdd = f.page.getByTestId("hub-add-entry");
      const hubDashboard = f.page.getByTestId("hub-open-dashboard");
      await expect(hubAdd).toBeVisible();
      await expect(hubDashboard).toBeVisible();
      await expect(f.page.getByTestId("hub-total-money")).toHaveText("Rp12.150.000");
      // Above the fold: both big buttons end well clear of the 844px viewport's bottom navigation.
      for (const button of [hubAdd, hubDashboard]) {
        const b = await button.boundingBox();
        expect(b!.y + b!.height).toBeLessThanOrEqual(844 - 60);
        expect(b!.height).toBeGreaterThanOrEqual(88);
      }
      expect(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await screenshot(f.page, `hub-mobile-${width}`);
      await openDashboard(f.page);
      await expect(f.page.getByTestId("total-wealth")).toBeVisible();
      expect(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      const nav = f.page.getByRole("navigation", { name: "Mobile navigation" });
      for (const link of await nav.getByRole("link").all()) {
        const b = await link.boundingBox();
        expect(b!.height).toBeGreaterThanOrEqual(44);
      }
      await screenshot(f.page, `dashboard-mobile-${width}`);
      await nav.getByRole("button", { name: "Add entry", exact: true }).click();
      await f.page.getByRole("button", { name: "Expense Money going out" }).click();
      await expect(f.page.locator("#entry-amount")).toBeVisible();
      expect(
        await f.page.getByRole("dialog").evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
      await screenshot(f.page, `add-entry-mobile-${width}`);
      await f.page.getByRole("button", { name: "Close", exact: true }).click();
    }
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});
test("Create decimal income refreshes dashboard and balances after success", async ({
  browser,
}) => {
  const f = await fixture(browser);
  try {
    await f.page.goto("/app");
    await openDashboard(f.page);
    await expect(f.page.getByTestId("total-wealth")).toHaveText("Rp12.150.000");
    const before = f.requests.filter((r) => r.path.endsWith("dashboard_summary")).length;
    await f.page
      .getByRole("button", { name: "Add entry", exact: true })
      .filter({ visible: true })
      .last()
      .click();
    await f.page.getByRole("button", { name: "Income Money coming in" }).click();
    await f.page.locator("#entry-amount").fill("125.50");
    await f.page.locator("#entry-category").click();
    await f.page.getByRole("option", { name: "Salary", exact: true }).click();
    await screenshot(f.page, "add-transaction");
    await f.page.getByRole("button", { name: "Save income", exact: true }).click();
    await expect(f.page.getByRole("dialog")).toHaveCount(0);
    await expect(f.page.getByTestId("total-wealth")).toHaveText("Rp12.150.125,5");
    expect(f.requests.filter((r) => r.path.endsWith("dashboard_summary")).length).toBeGreaterThan(
      before,
    );
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});
test("Malformed amount remains visible and cannot be submitted", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.page.goto("/app");
    await openDashboard(f.page);
    await expect(f.page.getByTestId("total-wealth")).toBeVisible();
    await f.page
      .getByRole("button", { name: "Add entry", exact: true })
      .filter({ visible: true })
      .last()
      .click();
    await f.page.getByRole("button", { name: "Expense Money going out" }).click();
    await f.page.locator("#entry-amount").fill("-500");
    await expect(f.page.locator("#entry-amount")).toHaveValue("-500");
    await expect(f.page.locator("#entry-amount")).toHaveAttribute("aria-invalid", "true");
    await expect(f.page.getByRole("button", { name: "Save expense" })).toBeDisabled();
    expect(f.requests.some((r) => r.path.endsWith("mutate_entry"))).toBe(false);
    await screenshot(f.page, "invalid-amount");
  } finally {
    await f.close();
  }
});
test("Transfer can be edited unchanged against its already-debited source", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.asUser(async () => {
      const t = (
        await f.db.query<{ transaction_date: Date }>(
          "select transaction_date from public.transfers where id=$1",
          [f.ids.transfer],
        )
      ).rows[0]!;
      const date =
        typeof t.transaction_date === "string"
          ? t.transaction_date
          : t.transaction_date.toISOString().slice(0, 10);
      await f.db.query("select public.mutate_entry('transfer','update',$1,$2)", [
        JSON.stringify({
          fromAccountId: f.ids.a,
          toAccountId: f.ids.c,
          amount: 8_000_000,
          fee: 2500,
          date,
          description: "Weekly cash top-up",
        }),
        f.ids.transfer,
      ]);
    });
    await f.page.goto("/app/transactions");
    await f.page.getByRole("button").filter({ hasText: "Everyday → Pocket money" }).click();
    await f.page.getByRole("button", { name: "Edit", exact: true }).click();
    await f.page.locator("#entry-desc").fill("A corrected note");
    await f.page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(f.page.getByRole("dialog")).toHaveCount(0);
    await expect(f.page.getByText("A corrected note", { exact: false })).toBeVisible();
    expect(f.requests.some((r) => r.path.endsWith("mutate_entry"))).toBe(true);
  } finally {
    await f.close();
  }
});
test("First-account onboarding creates account and completes onboarding", async ({ browser }) => {
  const f = await fixture(browser, { empty: true, onboarding: true });
  try {
    await f.page.goto("/app");
    await expect(f.page).toHaveURL(/\/onboarding$/);
    await screenshot(f.page, "onboarding");
    await f.page.getByRole("button", { name: "Add my first account" }).click();
    await f.page.locator("#acc-name").fill("First wallet");
    await f.page.locator("#acc-initial").fill("12.34");
    await f.page.getByRole("button", { name: "Add account", exact: true }).click();
    await expect(f.page).toHaveURL(/\/app\/?$/);
    await expect(f.page.getByTestId("hub-total-money")).toHaveText("Rp12,34");
    await openDashboard(f.page);
    await expect(f.page.getByTestId("total-wealth")).toHaveText("Rp12,34");
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});
test("Accounts archive and restore preserve wealth", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.page.goto("/app/accounts");
    await expect(f.page.getByText("Rp12.150.000", { exact: true })).toBeVisible();
    await screenshot(f.page, "accounts");
    await f.page.getByRole("button", { name: "Actions for Rainy day" }).click();
    await f.page.getByRole("menuitem", { name: "Archive", exact: true }).click();
    await expect(f.page.getByText("Archived", { exact: true })).toBeVisible();
    await expect(f.page.getByText("Rp12.150.000", { exact: true })).toBeVisible();
    await f.page.getByRole("button", { name: "Actions for Rainy day" }).click();
    await f.page.getByRole("menuitem", { name: "Restore", exact: true }).click();
    await expect(f.page.getByRole("heading", { name: "Archived", exact: true })).toHaveCount(0);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});
test("Manual correction stays available as an advanced option and opening stays unchanged", async ({
  browser,
}) => {
  const f = await fixture(browser);
  try {
    await f.page.goto("/app/accounts/" + f.ids.a);
    await f.page.getByTestId("open-reconcile").click();
    await f.page.getByRole("button", { name: "Manual correction (advanced)" }).click();
    await f.page.locator("#correction-amount").fill("-125.50");
    await f.page.locator("#correction-reason").fill("Reconciled against statement");
    await f.page.getByRole("button", { name: "Record correction" }).click();
    await expect(f.page.getByRole("dialog")).toHaveCount(0);
    const rows = await f.asUser(() =>
      f.db.query<{ initial_balance: string }>(
        "select initial_balance from public.accounts where id=$1",
        [f.ids.a],
      ),
    );
    expect(Number(rows.rows[0]!.initial_balance)).toBe(4_000_000);
    await expect(f.page.getByText("Reconciled against statement", { exact: false })).toBeVisible();
    await screenshot(f.page, "account-detail");
  } finally {
    await f.close();
  }
});
test("History search runs before pagination and cursor loads next page", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.asUser(async () => {
      const cat = (
        await f.db.query<{ id: string }>("select id from public.categories where name='Salary'")
      ).rows[0]!.id;
      for (let i = 0; i < 30; i++)
        await f.db.query(
          "select public.mutate_entry('transaction','create',$1,null,gen_random_uuid())",
          [
            JSON.stringify({
              accountId: f.ids.a,
              type: "income",
              amount: 1,
              fee: 0,
              date: "2026-01-02",
              categoryId: cat,
              description: `Older searchable note ${i}`,
            }),
          ],
        );
    });
    await f.page.goto("/app/transactions");
    await expect(f.page.getByRole("button", { name: "Load more activity" })).toBeVisible();
    await f.page.getByRole("button", { name: "Load more activity" }).click();
    await expect(f.page.getByText("36 entries loaded", { exact: false })).toBeVisible();
    await f.page
      .getByRole("textbox", { name: "Search all activity" })
      .fill("Older searchable note 0");
    await expect(f.page.getByText("1 entries loaded", { exact: false })).toBeVisible();
    await expect(f.page.getByText("Older searchable note 0", { exact: false })).toBeVisible();
    await f.page.getByRole("textbox", { name: "Search all activity" }).fill("");
    // Returning to the unfiltered key preserves its already loaded pages.
    await expect(f.page.getByText("36 entries loaded", { exact: false })).toBeVisible();
    await screenshot(f.page, "history");
  } finally {
    await f.close();
  }
});
test("Settings save profile; privacy covers overview, accounts and history", async ({
  browser,
}) => {
  const f = await fixture(browser);
  try {
    await f.page.goto("/app/settings");
    await f.page.locator("#settings-name").fill("Alya Putri");
    await f.page.getByRole("button", { name: "Save profile" }).click();
    await expect(f.page.getByText("Profile updated", { exact: true })).toBeVisible();
    await screenshot(f.page, "settings");
    await f.page.getByRole("switch", { name: "Hide display amounts" }).click();
    for (const route of ["/app", "/app/accounts", "/app/transactions"]) {
      await f.page.goto(route);
      await expect(f.page.getByRole("button", { name: "Show amounts" })).toBeVisible();
      await expect(f.page.locator("main")).not.toContainText(/Rp\d/);
    }
    await screenshot(f.page, "privacy-mode");
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});
test("Read error is explicit, never successful zero; retry recovers", async ({ browser }) => {
  const options = { dashboardError: true };
  const f = await fixture(browser, options);
  try {
    await f.page.goto("/app");
    await expect(f.page.getByTestId("hub-total-money")).toHaveText("Total could not load");
    await expect(f.page.getByTestId("hub-total-money")).not.toContainText("Rp0");
    await openDashboard(f.page);
    await expect(f.page.getByRole("heading", { name: "Your data is unavailable" })).toBeVisible();
    await expect(f.page.getByTestId("total-wealth")).toHaveCount(0);
    await screenshot(f.page, "dashboard-error");
    options.dashboardError = false;
    await f.page.getByRole("button", { name: "Try again" }).click();
    await expect(f.page.getByTestId("total-wealth")).toHaveText("Rp12.150.000");
  } finally {
    await f.close();
  }
});
test("Empty dashboard has a working account action", async ({ browser }) => {
  const f = await fixture(browser, { empty: true });
  try {
    await f.page.goto("/app");
    await openDashboard(f.page);
    await expect(f.page.getByRole("heading", { name: "Your money deserves a home" })).toBeVisible();
    await screenshot(f.page, "empty-dashboard");
    await f.page.getByRole("button", { name: "Add an account", exact: true }).click();
    await expect(f.page.getByRole("dialog")).toBeVisible();
  } finally {
    await f.close();
  }
});
test("Sign out removes private screens and returns to login", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.page.goto("/app");
    await openDashboard(f.page);
    await expect(f.page.getByTestId("total-wealth")).toBeVisible();
    await f.page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(f.page).toHaveURL(/\/login$/);
    await expect(f.page.getByTestId("total-wealth")).toHaveCount(0);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Keyboard entry retains focus in the dialog and restores it on Escape", async ({
  browser,
}) => {
  const f = await fixture(browser);
  try {
    await f.page.goto("/app");
    await openDashboard(f.page);
    await expect(f.page.getByTestId("total-wealth")).toBeVisible();
    const trigger = f.page
      .getByRole("button", { name: "Add entry", exact: true })
      .filter({ visible: true })
      .last();
    await trigger.focus();
    await f.page.keyboard.press("Enter");
    await expect(f.page.getByRole("dialog")).toBeVisible();
    for (let i = 0; i < 8; i++) {
      await f.page.keyboard.press("Tab");
      expect(
        await f.page.getByRole("dialog").evaluate((el) => el.contains(document.activeElement)),
      ).toBe(true);
    }
    await f.page.keyboard.press("Escape");
    await expect(f.page.getByRole("dialog")).toHaveCount(0);
    await expect(trigger).toBeFocused();
  } finally {
    await f.close();
  }
});
test("Login failure recovers without showing protected data", async ({ browser }) => {
  const options = { anonymous: true, loginError: true };
  const f = await fixture(browser, options);
  try {
    await f.page.goto("/login");
    await f.page.getByLabel("Email", { exact: true }).fill("alya@example.invalid");
    await f.page.getByLabel("Password", { exact: true }).fill("SyntheticPass123!");
    await f.page.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(f.page.getByRole("alert")).toBeVisible();
    await expect(f.page.getByRole("button", { name: "Log in", exact: true })).toBeEnabled();
    await expect(f.page.getByTestId("total-wealth")).toHaveCount(0);
    options.loginError = false;
    await f.page.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(f.page.getByTestId("hub-total-money")).toHaveText("Rp12.150.000");
    await openDashboard(f.page);
    await expect(f.page.getByTestId("total-wealth")).toHaveText("Rp12.150.000");
  } finally {
    await f.close();
  }
});
test("Account read failure is not an empty account list or a zero balance", async ({ browser }) => {
  const options = { accountsError: true };
  const f = await fixture(browser, options);
  try {
    await f.page.goto("/app/accounts");
    await expect(f.page.getByRole("heading", { name: "Your data is unavailable" })).toBeVisible();
    await expect(f.page.locator("main")).not.toContainText("Rp0");
    await screenshot(f.page, "accounts-error");
    options.accountsError = false;
    await f.page.getByRole("button", { name: "Try again" }).click();
    await expect(f.page.getByText("Rp12.150.000", { exact: true })).toBeVisible();
  } finally {
    await f.close();
  }
});
test("Expired recovery link gives a usable reset journey", async ({ browser }) => {
  const f = await fixture(browser, { anonymous: true });
  try {
    await f.page.goto("/reset-password");
    await expect(f.page.getByRole("heading", { name: "Link expired" })).toBeVisible();
    await f.page.getByRole("link", { name: "Request a new link" }).click();
    await f.page.getByLabel("Email", { exact: true }).fill("alya@example.invalid");
    await f.page.getByRole("button", { name: "Send reset link" }).click();
    await expect(f.page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  } finally {
    await f.close();
  }
});

test("Core account, activity and settings pages fit narrow mobile screens", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    for (const width of [320, 390])
      for (const route of ["accounts", "transactions", "settings"]) {
        await f.page.setViewportSize({ width, height: 844 });
        await f.page.goto("/app/" + route);
        await expect(f.page.locator("main h1")).toBeVisible();
        await expect(f.page.locator("main [role=status]")).toHaveCount(0);
        expect(
          await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBe(true);
        await screenshot(f.page, route + "-mobile-" + width);
      }
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Income with a larger fee previews and saves a net loss accurately", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.page.goto("/app");
    await openDashboard(f.page);
    await expect(f.page.getByTestId("total-wealth")).toBeVisible();
    await f.page
      .getByRole("button", { name: "Add entry", exact: true })
      .filter({ visible: true })
      .last()
      .click();
    await f.page.getByRole("button", { name: "Income Money coming in" }).click();
    await f.page.locator("#entry-amount").fill("1");
    await f.page.locator("#entry-fee").fill("2");
    await f.page.locator("#entry-category").click();
    await f.page.getByRole("option", { name: "Salary", exact: true }).click();
    await expect(
      f.page.getByText("Total money impact").locator("..").getByText("-Rp1", { exact: true }),
    ).toBeVisible();
    await f.page.getByRole("button", { name: "Save income", exact: true }).click();
    await expect(f.page.getByTestId("total-wealth")).toHaveText("Rp12.149.999");
  } finally {
    await f.close();
  }
});

test("Quick hub: two big actions, dashboard toggle and back button", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.page.goto("/app");
    await expect(f.page.getByRole("heading", { name: /^Hi, / })).toBeVisible();
    await expect(f.page.getByTestId("hub-total-money")).toHaveText("Rp12.150.000");
    await expect(f.page.getByTestId("total-wealth")).toHaveCount(0);

    // Big button 1 opens the existing EntryDialog straight from the hub.
    await f.page.getByTestId("hub-add-entry").click();
    await expect(f.page.getByRole("dialog")).toBeVisible();
    await expect(f.page.getByRole("button", { name: "Expense Money going out" })).toBeVisible();
    await f.page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(f.page.getByRole("dialog")).toHaveCount(0);

    // Big button 2 reveals the complete dashboard.
    await openDashboard(f.page);
    await expect(f.page.getByTestId("total-wealth")).toHaveText("Rp12.150.000");
    await expect(f.page.getByText("Balances and recorded flows agree.")).toBeVisible();
    await expect(f.page.getByText("Spending rhythm")).toBeVisible();
    await expect(f.page.getByText("Recent activity")).toBeVisible();

    // The dashboard keeps a quick "Isi Data" action ...
    await f.page.getByRole("button", { name: "Add Data", exact: true }).click();
    await expect(f.page.getByRole("dialog")).toBeVisible();
    await f.page.getByRole("button", { name: "Close", exact: true }).click();

    // ... and a way back to the hub.
    await f.page.getByRole("button", { name: "Back to Quick Hub" }).click();
    await expect(f.page.getByTestId("hub-open-dashboard")).toBeVisible();
    await expect(f.page.getByTestId("total-wealth")).toHaveCount(0);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Quick hub speaks Indonesian by default and every hub string is translated", async ({
  browser,
}) => {
  const f = await fixture(browser, { lang: "id" });
  try {
    await f.page.goto("/app");
    await expect(f.page.getByRole("heading", { name: /^Halo, Alya/ })).toBeVisible();
    await expect(f.page.getByText("Mau ngapain hari ini?")).toBeVisible();
    await expect(f.page.getByText("Isi Data Baru")).toBeVisible();
    await expect(f.page.getByText("Buka Rincian Dashboard")).toBeVisible();
    await f.page.getByTestId("hub-add-entry").click();
    await expect(f.page.getByRole("button", { name: "Pengeluaran Uang keluar" })).toBeVisible();
    await expect(
      f.page.getByRole("button", { name: "Tarik Tunai Ambil tunai dari ATM" }),
    ).toBeVisible();
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});
test("Reconcile: server previews the gap, saves it, and the badge and history update", async ({
  browser,
}) => {
  const f = await fixture(browser);
  try {
    await f.page.goto("/app/accounts/" + f.ids.a);
    await f.page.getByTestId("open-reconcile").click();
    await f.page.locator("#recon-statement").fill("3999000");
    await expect(f.page.getByTestId("reconcile-gap")).toBeVisible();
    await f.page.getByRole("button", { name: "Match & save" }).click();
    await expect(f.page.getByTestId("reconcile-result")).toBeVisible();
    await f.page.getByRole("button", { name: "Done" }).click();
    await expect(f.page.getByTestId("reconcile-history")).toBeVisible();
    await expect(f.page.getByTestId("reconcile-badge").first()).toBeVisible();
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Fee leak card shows on the dashboard and fits narrow screens", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    for (const width of [320, 360, 390, 430]) {
      await f.page.setViewportSize({ width, height: 800 });
      await f.page.goto("/app");
      await openDashboard(f.page);
      await expect(f.page.getByTestId("fee-leak-card")).toBeVisible();
      const overflow = await f.page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    }
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Free plan: the 4th account explains the limit and starts hosted checkout", async ({
  browser,
}) => {
  const f = await fixture(browser, { plan: "free" });
  try {
    await f.page.goto("/app/accounts");
    await f.page
      .getByRole("button", { name: /^Add account$/i })
      .first()
      .click();
    await expect(f.page.getByTestId("account-limit")).toBeVisible();
    await expect(f.page.getByTestId("upgrade-card")).toContainText("3 accounts");
    await f.context.route("https://checkout.example.invalid/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<p>checkout</p>" }),
    );
    await f.page.getByTestId("upgrade-button").click();
    await expect
      .poll(() => f.requests.filter((r) => r.path === "/functions/v1/create-checkout").length)
      .toBe(1);
    await expect(f.page).toHaveURL("https://checkout.example.invalid/pay");
  } finally {
    await f.close();
  }
});

test("Free plan: the fee report shows only this month's total with an upgrade card", async ({
  browser,
}) => {
  const f = await fixture(browser, { plan: "free" });
  try {
    await f.page.goto("/app");
    await openDashboard(f.page);
    await expect(f.page.getByTestId("fee-leak-card")).toBeVisible();
    await expect(f.page.getByTestId("fee-leak-total")).toBeVisible();
    await expect(f.page.getByTestId("upgrade-card")).toBeVisible();
    await expect(f.page.getByTestId("fee-leak-projection")).toHaveCount(0);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Settings show the plan, switch language, and Pro members see no upgrade card", async ({
  browser,
}) => {
  const free = await fixture(browser, { plan: "free" });
  try {
    await free.page.goto("/app/settings");
    await expect(free.page.getByTestId("plan-badge")).toHaveText("Free plan");
    await expect(free.page.getByTestId("upgrade-card")).toBeVisible();
    await free.page.getByRole("button", { name: "Bahasa Indonesia" }).click();
    await expect(free.page.getByRole("heading", { name: "Buat jadi milikmu." })).toBeVisible();
    await expect(free.page.getByTestId("plan-badge")).toHaveText("Paket Gratis");
  } finally {
    await free.close();
  }
  const pro = await fixture(browser);
  try {
    await pro.page.goto("/app/settings");
    await expect(pro.page.getByTestId("plan-badge")).toHaveText("Lifetime Pro");
    await expect(pro.page.getByTestId("upgrade-card")).toHaveCount(0);
    for (const width of [320, 390]) {
      await pro.page.setViewportSize({ width, height: 800 });
      expect(
        await pro.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBe(true);
    }
  } finally {
    await pro.close();
  }
});

test("PWA: manifest, icons and a static-only service worker are served", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.page.goto("/app");
    const manifestHref = await f.page.locator('link[rel="manifest"]').getAttribute("href");
    expect(manifestHref).toBe("/manifest.webmanifest");
    const manifest = await (await f.page.request.get("/manifest.webmanifest")).json();
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/app");
    for (const icon of manifest.icons) {
      const res = await f.page.request.get(icon.src);
      expect(res.ok()).toBe(true);
      expect(res.headers()["content-type"]).toContain("image/png");
    }
    const sw = await (await f.page.request.get("/sw.js")).text();
    expect(sw).toContain("self.location.origin");
    expect(sw).not.toMatch(/rpc|rest\/v1/);
  } finally {
    await f.close();
  }
});

test("Indonesian is complete on login, accounts and activity, including default categories", async ({
  browser,
}) => {
  const anon = await fixture(browser, { anonymous: true, lang: "id" });
  try {
    await anon.page.goto("/login");
    await expect(anon.page.getByRole("heading", { name: "Selamat datang kembali" })).toBeVisible();
    await expect(anon.page.getByRole("button", { name: "Masuk", exact: true })).toBeVisible();
    await expect(anon.page.getByText("Lebih jelas.").first()).toBeVisible();
  } finally {
    await anon.close();
  }
  const f = await fixture(browser, { lang: "id" });
  try {
    await f.page.goto("/app/accounts");
    await expect(f.page.getByRole("heading", { name: "Uangmu, di mana pun." })).toBeVisible();
    await expect(f.page.getByText("Total kekayaan")).toBeVisible();
    await expect(f.page.getByRole("link", { name: "Aktivitas" }).first()).toBeVisible();
    await f.page.goto("/app/transactions");
    await expect(f.page.getByRole("heading", { name: "Setiap gerakan kecil." })).toBeVisible();
    await expect(f.page.getByText("Makanan").first()).toBeVisible();
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Landing sends a signed-in user to /app and keeps the session across reloads", async ({
  browser,
}) => {
  const f = await fixture(browser);
  try {
    await f.page.goto("/");
    await expect(f.page).toHaveURL(/\/app\/?$/);
    await expect(f.page.getByTestId("hub-open-dashboard")).toBeVisible();
    await f.page.reload();
    await expect(f.page).toHaveURL(/\/app\/?$/);
    await expect(f.page.getByTestId("hub-open-dashboard")).toBeVisible();
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Landing stays visible for visitors without a session", async ({ browser }) => {
  const f = await fixture(browser, { anonymous: true });
  try {
    await f.page.goto("/");
    await expect(f.page.getByRole("heading", { level: 1 })).toContainText("Your money.");
    await expect(f.page.getByRole("link", { name: "Log in" })).toBeVisible();
    await f.page.waitForTimeout(1000);
    await expect(f.page).toHaveURL(/\/$/);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

const SIGNUP_EMAIL = "pembeli@example.invalid";
const SIGNUP_PASSWORD = "SyntheticPass123!";

test("Register: confirm password must match before sign-up is sent", async ({ browser }) => {
  const f = await fixture(browser, { anonymous: true, lang: "id" });
  try {
    await f.page.goto("/register");
    await f.page.getByLabel("Nama lengkap").fill("Pembeli Uji");
    await f.page.getByLabel("Email", { exact: true }).fill(SIGNUP_EMAIL);
    await f.page.getByLabel("Password", { exact: true }).fill(SIGNUP_PASSWORD);
    await f.page.getByLabel("Konfirmasi Password").fill("SyntheticPass123?");
    await expect(f.page.getByText("Password dan konfirmasi belum sama.")).toBeVisible();
    await f.page.getByRole("button", { name: "Buat akun" }).click();
    await expect(f.page.getByRole("alert")).toContainText("Konfirmasi password tidak sama");
    await expect(f.page.getByLabel("Konfirmasi Password")).toBeFocused();
    expect(f.requests.some((r) => r.path === "/auth/v1/signup")).toBe(false);
    await screenshot(f.page, "register-mismatch");

    await f.page.getByLabel("Konfirmasi Password").fill(SIGNUP_PASSWORD);
    await expect(f.page.getByText("Password dan konfirmasi belum sama.")).toHaveCount(0);
    await f.page.getByRole("button", { name: "Buat akun" }).click();
    await expect(f.page.getByRole("heading", { name: "Verifikasi Kode Email" })).toBeVisible();
    expect(f.requests.filter((r) => r.path === "/auth/v1/signup")).toHaveLength(1);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Register: email code verifies the account, with resend and back-to-login", async ({
  browser,
}) => {
  const f = await fixture(browser, { anonymous: true, lang: "id" });
  try {
    await f.page.clock.install();
    await f.page.goto("/register");
    await f.page.getByLabel("Nama lengkap").fill("Pembeli Uji");
    await f.page.getByLabel("Email", { exact: true }).fill(SIGNUP_EMAIL);
    await f.page.getByLabel("Password", { exact: true }).fill(SIGNUP_PASSWORD);
    await f.page.getByLabel("Konfirmasi Password").fill(SIGNUP_PASSWORD);
    await f.page.getByRole("button", { name: "Buat akun" }).click();

    await expect(f.page.getByRole("heading", { name: "Verifikasi Kode Email" })).toBeVisible();
    await expect(
      f.page.getByText(`Kami telah mengirim kode verifikasi ke ${SIGNUP_EMAIL}.`, { exact: false }),
    ).toBeVisible();
    await screenshot(f.page, "register-verify");

    const code = f.page.getByLabel("Kode OTP (6 digit)");
    const verify = f.page.getByRole("button", { name: "Verifikasi & Masuk" });
    await expect(verify).toBeDisabled();
    await code.fill("12ab34");
    await expect(code).toHaveValue("1234");
    await expect(verify).toBeDisabled();

    // A wrong code is rejected clearly and nothing signs in.
    await code.fill("000000");
    await verify.click();
    await expect(f.page.getByRole("alert")).toContainText("Kode belum bisa diverifikasi");
    await expect(f.page).toHaveURL(/\/register$/);

    // Resend is rate-limited by a visible countdown, then sends a fresh signup code.
    const resend = f.page.getByRole("button", { name: /Kirim ulang kode/ });
    await expect(resend).toBeDisabled();
    // React re-arms the 1s countdown timer between renders, so advance the fake clock stepwise.
    for (let i = 0; i < 65 && !(await resend.isEnabled()); i++) {
      await f.page.clock.runFor(1000);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    await expect(resend).toBeEnabled();
    await resend.click();
    await expect.poll(() => f.requests.filter((r) => r.path === "/auth/v1/resend").length).toBe(1);
    expect(f.requests.find((r) => r.path === "/auth/v1/resend")?.body).toMatchObject({
      type: "signup",
      email: SIGNUP_EMAIL,
    });

    // The right code verifies with type "signup" and lands the user in the app.
    await code.fill("123456");
    await verify.click();
    await expect(f.page).toHaveURL(/\/app\/?$/);
    await expect(f.page.getByTestId("hub-open-dashboard")).toBeVisible();
    expect(f.requests.filter((r) => r.path === "/auth/v1/verify").at(-1)?.body).toMatchObject({
      email: SIGNUP_EMAIL,
      token: "123456",
      type: "signup",
    });
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Register: verification step can go back to login or edit the email", async ({ browser }) => {
  const f = await fixture(browser, { anonymous: true, lang: "id" });
  try {
    await f.page.goto("/register");
    await f.page.getByLabel("Nama lengkap").fill("Pembeli Uji");
    await f.page.getByLabel("Email", { exact: true }).fill(SIGNUP_EMAIL);
    await f.page.getByLabel("Password", { exact: true }).fill(SIGNUP_PASSWORD);
    await f.page.getByLabel("Konfirmasi Password").fill(SIGNUP_PASSWORD);
    await f.page.getByRole("button", { name: "Buat akun" }).click();
    await expect(f.page.getByRole("heading", { name: "Verifikasi Kode Email" })).toBeVisible();
    await f.page.getByRole("button", { name: "Ubah email" }).click();
    await expect(f.page.getByLabel("Email", { exact: true })).toHaveValue(SIGNUP_EMAIL);
    await f.page.getByRole("button", { name: "Buat akun" }).click();
    await expect(f.page.getByRole("heading", { name: "Verifikasi Kode Email" })).toBeVisible();
    await f.page.getByRole("link", { name: "Kembali ke Login" }).click();
    await expect(f.page).toHaveURL(/\/login$/);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Money plan: honest unknown, estimate, account purposes and narrow screens", async ({
  browser,
}) => {
  const f = await fixture(browser);
  try {
    await f.page.setViewportSize({ width: 360, height: 800 });
    await f.page.goto("/app");
    const card = f.page.getByTestId("readiness-card");
    await expect(card).toContainText("Not enough data yet");
    await screenshot(f.page, "mobile-hub-readiness");
    await card.click();
    await expect(f.page).toHaveURL(/\/app\/money-plan$/);
    await expect(f.page.getByTestId("readiness-safe")).toHaveText("Cannot be calculated yet");
    await expect(f.page.getByTestId("pocket-investable")).toContainText("—");
    await screenshot(f.page, "mobile-plan-unknown");

    await f.page.getByRole("button", { name: "Open settings" }).click();
    const dialog = f.page.getByRole("dialog");
    await dialog.getByLabel("Who depends on your income?").selectOption("single");
    await dialog
      .getByLabel("Do you have paylater or credit-card debt that charges interest?")
      .selectOption("no");
    await dialog.getByLabel("Estimated monthly spending").fill("2000000");
    await dialog.getByLabel("Rainy day").selectOption("darurat");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    // Rp3,5 jt tagged as emergency money, against a 3 x Rp2 jt target of Rp6 jt.
    await expect(f.page.getByTestId("readiness-safe")).not.toHaveText("Cannot be calculated yet");
    await expect(f.page.getByTestId("readiness-score")).toContainText("out of 100");
    await expect(f.page.getByTestId("pocket-emergency")).not.toContainText("—");
    await f.page.evaluate(() => window.scrollTo(0, 0));
    await screenshot(f.page, "mobile-plan-assessed");

    for (const width of [320, 360, 430]) {
      await f.page.setViewportSize({ width, height: 800 });
      expect(
        await f.page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
    }
    expect(f.unexpected).toEqual([]);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Money plan on the Free plan in Indonesian explains Pro and hides amounts in privacy", async ({
  browser,
}) => {
  const f = await fixture(browser, { plan: "free", lang: "id" });
  try {
    await f.page.setViewportSize({ width: 360, height: 800 });
    await f.context.addInitScript((id) => {
      localStorage.setItem("maylis.privacy." + id, "1");
    }, f.uid);
    await f.page.goto("/app/money-plan");
    await expect(f.page.getByTestId("readiness-status")).toContainText("Belum bisa dinilai");
    await expect(f.page.getByTestId("pocket-goals")).toContainText("••••••");
    // Free sees the classes and the disclaimer, not the simulator.
    const guide = f.page.getByTestId("asset-guide");
    await expect(guide.getByTestId("asset-disclaimer")).toContainText("berizin OJK");
    await expect(guide.getByTestId("upgrade-card")).toBeVisible();
    await expect(guide.getByLabel("Profil risiko")).toHaveCount(0);
    await f.page.getByRole("button", { name: "Pengaturan penilaian" }).click();
    const dialog = f.page.getByRole("dialog");
    await expect(dialog.getByTestId("upgrade-card")).toBeVisible();
    await expect(dialog.getByLabel("Pengali dana darurat")).toHaveCount(0);
    await f.page.waitForTimeout(400); // dialog fade-in
    await screenshot(f.page, "mobile-plan-free-id");
    expect(f.unexpected).toEqual([]);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Asset guide: saved profile and horizon, exact simulation, fits 360 to 430 pixels", async ({
  browser,
}) => {
  const f = await fixture(browser);
  try {
    // Rp2 jt estimate x 3 = Rp6 jt fund: full once Rainy day is tagged, so there is a safe amount.
    await f.asUser(async () => {
      await f.db.query("select public.save_money_profile($1)", [
        JSON.stringify({
          dependents_profile: "single",
          has_high_interest_debt: false,
          manual_monthly_expense: "2000000",
        }),
      ]);
      await f.db.query("select public.set_account_purpose($1,'darurat')", [f.ids.b]);
    });
    await f.page.setViewportSize({ width: 360, height: 800 });
    await f.page.goto("/app");
    await expect(f.page.getByTestId("readiness-card")).toContainText("Emergency fund 100%");
    await f.page.goto("/app/money-plan");
    await expect(f.page.getByTestId("readiness-status")).toContainText("Start gradually");
    const guide = f.page.getByTestId("asset-guide");
    await expect(guide.getByTestId("asset-disclaimer")).toContainText("not investment advice");
    await expect(guide.getByTestId("asset-choose")).toBeVisible();

    await guide.getByLabel("Risk profile").selectOption("moderate");
    await expect(guide.getByLabel("Risk profile")).toBeEnabled();
    await guide.getByLabel("When will you need the money?").selectOption("y1_3");
    await expect(guide.getByTestId("asset-mid")).toContainText("50%");
    await guide.getByLabel("Amount to simulate").fill("7500000");
    await expect(guide.getByTestId("asset-low")).toContainText("Rp3.000.000");
    await expect(guide.getByTestId("asset-mid")).toContainText("Rp3.750.000");
    await expect(guide.getByTestId("asset-growth")).toContainText("Rp750.000");
    await expect(guide.getByTestId("asset-above-safe")).toBeVisible();
    await guide.getByLabel("Amount to simulate").fill("1000000");
    await expect(guide.getByTestId("assetNoteSbnMinimum")).toBeVisible();

    // The choices are stored in PostgreSQL, so they survive a reload.
    await f.page.reload();
    await expect(guide.getByLabel("Risk profile")).toHaveValue("moderate");
    await expect(guide.getByLabel("When will you need the money?")).toHaveValue("y1_3");

    for (const width of [360, 390, 430]) {
      await f.page.setViewportSize({ width, height: 800 });
      const clipped = await f.page.evaluate(() =>
        [...document.querySelectorAll("main *")]
          .filter((el) => {
            const box = el.getBoundingClientRect();
            return box.width > 0 && (box.right > window.innerWidth + 0.5 || box.left < -0.5);
          })
          .map((el) => el.tagName + "." + el.getAttribute("class")),
      );
      expect(clipped, `clipped at ${width}px`).toEqual([]);
      await screenshot(f.page, `asset-guide-${width}`);
    }

    await f.context.addInitScript(() => {
      if (location.origin === "http://127.0.0.1:4173") localStorage.setItem("maylis_lang", "id");
    });
    await f.page.setViewportSize({ width: 360, height: 800 });
    await f.page.reload();
    await expect(guide.getByTestId("asset-disclaimer")).toContainText("bukan nasihat");
    await expect(guide.getByTestId("asset-low")).toContainText("Risiko rendah");
    await screenshot(f.page, "asset-guide-id-360");
    await guide.getByLabel("Kapan uangnya akan dipakai?").selectOption("lt1");
    await expect(guide.getByTestId("assetNoteShort")).toBeVisible();
    await expect(guide.getByTestId("asset-growth")).toHaveCount(0);
    expect(f.unexpected).toEqual([]);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});
