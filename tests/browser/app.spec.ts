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
      await expect(f.page.getByTestId("hub-total-money")).toHaveText("Rp12.150.000");
      // Total money, both main actions and the shortcuts need no scrolling.
      for (const id of ["hub-total-money", "hub-add-income", "hub-add-expense", "quick-buy"]) {
        const b = await f.page.getByTestId(id).boundingBox();
        expect(b!.y + b!.height, id).toBeLessThanOrEqual(844 - 70);
        if (id !== "hub-total-money") expect(b!.height).toBeGreaterThanOrEqual(48);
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
    const addAccount = f.page.getByRole("button", { name: "Add an account", exact: true });
    await addAccount.click();
    await expect(f.page.getByRole("dialog")).toBeVisible();
    await f.page.getByRole("button", { name: "Close", exact: true }).click();
    await openDashboard(f.page);
    await expect(f.page.getByRole("heading", { name: "Your money deserves a home" })).toBeVisible();
    await screenshot(f.page, "empty-dashboard");
    await addAccount.click();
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

test("Home: hero shortcuts prefill the entry, the report and settings are one tap away", async ({
  browser,
}) => {
  const f = await fixture(browser);
  try {
    await f.page.setViewportSize({ width: 390, height: 844 });
    await f.page.goto("/app");
    await expect(f.page.getByRole("heading", { name: /^Hi, Alya/ })).toBeVisible();
    await expect(f.page.getByTestId("hub-total-money")).toHaveText("Rp12.150.000");
    await expect(f.page.getByRole("heading", { name: "Recent transactions" })).toBeVisible();

    const dialog = f.page.getByRole("dialog");
    for (const [button, title] of [
      [f.page.getByTestId("hub-add-income"), "Income"],
      [f.page.getByTestId("hub-add-expense"), "Expense"],
      [f.page.getByRole("button", { name: "Transfer", exact: true }), "Transfer"],
      [f.page.getByRole("button", { name: "Withdraw", exact: true }), "Cash withdrawal"],
    ] as const) {
      await button.click();
      await expect(dialog.getByRole("heading", { level: 2 })).toHaveText(title);
      await expect(dialog.locator("#entry-amount")).toBeVisible();
      // "Change type" goes back to the full list and the shortcut is not applied again.
      await dialog.getByRole("button", { name: "Change type" }).click();
      await expect(dialog.getByRole("button", { name: "Expense Money going out" })).toBeVisible();
      await f.page.getByRole("button", { name: "Close", exact: true }).click();
      await expect(dialog).toHaveCount(0);
    }

    // The eye hides every amount.
    await f.page.getByRole("button", { name: "Hide amounts" }).click();
    await expect(f.page.locator("main")).not.toContainText(/Rp\d/);
    await f.page.getByRole("button", { name: "Show amounts" }).click();

    await openDashboard(f.page);
    await expect(f.page.getByTestId("total-wealth")).toHaveText("Rp12.150.000");
    await expect(f.page.getByText("Balances and recorded flows agree.")).toBeVisible();
    await f.page.getByRole("link", { name: "Back to Home" }).click();
    await f.page.getByRole("link", { name: "Settings" }).click();
    await expect(f.page.getByTestId("theme-section")).toBeVisible();
    await expect(f.page.getByTestId("plan-section")).toBeVisible();

    const nav = f.page.getByRole("navigation", { name: "Mobile navigation" });
    await expect(nav.getByRole("link")).toHaveText(["Home", "Accounts", "Activity", "Pockets"]);
    // Settings stays reachable from the header of every other page.
    for (const page of ["Accounts", "Activity", "Pockets"]) {
      await nav.getByRole("link", { name: page }).click();
      await expect(
        f.page.getByRole("banner").getByRole("link", { name: "Settings" }),
      ).toBeVisible();
    }
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Home speaks Indonesian by default", async ({ browser }) => {
  const f = await fixture(browser, { lang: "id" });
  try {
    await f.page.setViewportSize({ width: 390, height: 844 });
    await f.page.goto("/app");
    await expect(f.page.getByRole("heading", { name: /^Halo, Alya/ })).toBeVisible();
    for (const text of ["Total uang", "Aksi cepat", "Mau beli", "Atur pos uangmu"])
      await expect(f.page.getByText(text, { exact: true }).first()).toBeVisible();
    await f.page.getByTestId("hub-add-expense").click();
    await expect(f.page.getByRole("dialog").getByRole("heading", { level: 2 })).toHaveText(
      "Pengeluaran",
    );
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Black Mode is saved, survives a reload without a white flash and follows other tabs", async ({
  browser,
}) => {
  const f = await fixture(browser);
  try {
    await f.page.setViewportSize({ width: 390, height: 844 });
    const color = () => f.page.locator('meta[name="theme-color"]').getAttribute("content");
    const background = () => f.page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await f.page.goto("/app");
    expect(await background()).toBe("rgb(248, 250, 252)");
    await f.page.getByRole("button", { name: "Switch to Black Mode" }).click();
    await expect.poll(background).toBe("rgb(9, 9, 11)");
    expect(await color()).toBe("#09090b");

    // Record the theme at the moment <body> first exists, before the app's own code has run.
    await f.page.addInitScript(() => {
      new MutationObserver((_, observer) => {
        if (!document.body) return;
        observer.disconnect();
        (window as unknown as { firstDark: boolean }).firstDark =
          document.documentElement.classList.contains("dark");
      }).observe(document, { childList: true, subtree: true });
    });
    await f.page.reload();
    expect(
      await f.page.evaluate(() => (window as unknown as { firstDark: boolean }).firstDark),
    ).toBe(true);
    await expect(f.page.getByTestId("home-hero")).toBeVisible();
    expect(await background()).toBe("rgb(9, 9, 11)");
    expect(await color()).toBe("#09090b");
    await expect(f.page.locator('meta[name="theme-color"]')).toHaveCount(1);

    const other = await f.context.newPage();
    await other.goto("/app/settings");
    const choice = other.getByTestId("theme-section");
    await expect(choice.getByRole("button", { name: "Black" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await choice.getByRole("button", { name: "White" }).click();
    await expect.poll(background).toBe("rgb(248, 250, 252)");
    await expect.poll(color).toBe("#f8fafc");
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
    await expect(f.page.getByRole("heading", { level: 1 })).toContainText("safe to spend today");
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

test("Pockets: honest empty state, set aside, daily figure, payday and narrow screens", async ({
  browser,
}) => {
  const f = await fixture(browser);
  try {
    await f.page.setViewportSize({ width: 360, height: 800 });
    await f.page.goto("/app");
    const banner = f.page.getByTestId("home-banner");
    await expect(banner).toContainText("Set up your pockets");
    await expect(f.page.getByTestId("home-pockets")).toHaveCount(0);
    await banner.click();
    await expect(f.page).toHaveURL(/\/app\/money-plan$/);
    await expect(f.page.getByTestId("pocket-daily")).toHaveCount(0);
    await expect(f.page.getByTestId("purchase-simulator")).toHaveCount(0);

    await f.page.getByRole("button", { name: "Set up pockets" }).click();
    const dialog = f.page.getByRole("dialog");
    await dialog.getByLabel("Emergency fund").fill("10000000");
    await dialog.getByLabel("Savings").fill("3000000");
    await expect(dialog.getByTestId("pocket-form-over")).toContainText("Rp850.000");
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
    await dialog.getByLabel("Emergency fund").fill("5000000");
    await expect(dialog.getByTestId("pocket-form-left")).toHaveText("Rp4.150.000");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(f.page.getByTestId("pocket-monthly")).toContainText("Rp4.150.000");
    await expect(f.page.getByTestId("pocket-savings")).toContainText("Rp3.000.000");
    await expect(f.page.getByTestId("pocket-daily")).toContainText("Already spent today: Rp35.000");

    await f.page.getByLabel("Payday", { exact: true }).selectOption("31");
    await expect(f.page.getByText("Settings saved")).toBeVisible();
    await expect(f.page.getByLabel("Payday", { exact: true })).toHaveValue("31");
    const period = await f.page.getByTestId("payday-period").textContent();
    const days = /, (\d+) day/.exec(period!)![1];
    await expect(f.page.getByTestId("pocket-daily")).toContainText(`Split over ${days} day(s)`);

    await f.page.getByRole("button", { name: "Pocket settings" }).click();
    await dialog.getByLabel("Estimated monthly spending").fill("2000000");
    await dialog.getByLabel("Who depends on your income?").selectOption("single");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(f.page.getByTestId("ef-progress")).toContainText("83%"); // Rp5 jt of 3 x Rp2 jt
    expect(f.unexpected).toEqual([]);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Buying something: compare monthly and savings, record it, then edit its pocket", async ({
  browser,
}) => {
  const f = await fixture(browser);
  try {
    await f.asUser(() =>
      f.db.query("select public.set_pockets(5000000,3000000,0,0,gen_random_uuid())"),
    );
    await f.page.setViewportSize({ width: 360, height: 800 });
    await f.page.goto("/app");
    await expect(f.page.getByTestId("home-pockets")).toContainText("Rp4.150.000");
    await f.page.getByTestId("quick-buy").click();
    const sim = f.page.getByTestId("purchase-simulator");
    await expect(sim).toBeInViewport();
    await sim.getByLabel("Price").fill("800000");
    await sim.getByLabel("Item name (optional)").fill("Running shoes");
    const monthly = sim.getByTestId("buy-bulanan"),
      savings = sim.getByTestId("buy-tabungan");
    await expect(monthly).toContainText("Rp3.350.000");
    await expect(monthly).toContainText("was Rp4.150.000");
    await expect(savings).toContainText("Rp2.200.000");
    await expect(savings).toContainText("Rp4.150.000");
    await expect(sim.getByTestId("buy-accounts")).toContainText("Everyday, Rainy day");
    expect(f.requests.some((r) => r.path.endsWith("/mutate_entry"))).toBe(false);

    await sim.getByLabel("Price").fill("3500000");
    await expect(savings).toContainText("Short Rp500.000");
    await expect(savings.getByRole("button")).toBeDisabled();
    await sim.getByLabel("Price").fill("4200000");
    await expect(monthly).toContainText("Over budget");
    await sim.getByLabel("Price").fill("800000");

    await savings.getByRole("button").click();
    const dialog = f.page.getByRole("dialog");
    await expect(dialog.locator("#entry-amount")).toHaveValue("800000");
    await expect(dialog.locator("#entry-desc")).toHaveValue("Running shoes");
    await expect(dialog.getByRole("radio", { name: /^Savings/ })).toBeChecked();
    await expect(dialog.getByTestId("source-effect")).toContainText("Rp2.200.000 left");
    await dialog.locator("#entry-category").click();
    await f.page.getByRole("option", { name: "Shopping", exact: true }).click();
    await dialog.getByRole("button", { name: "Save expense" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(f.page.getByTestId("pocket-savings")).toContainText("Rp2.200.000");
    await expect(f.page.getByTestId("pocket-monthly")).toContainText("Rp4.150.000");
    expect(f.requests.find((r) => r.path.endsWith("/mutate_entry"))?.body).toMatchObject({
      p_payload: { pocket: "tabungan", amount: "800000.00" },
    });

    // The label shows in the list; editing starts from the money as it was before this entry.
    await f.page.goto("/app/transactions");
    const row = f.page.getByRole("button", { name: /Running shoes/ });
    await expect(row).toContainText("Savings");
    await row.click();
    await f.page.getByRole("button", { name: "Edit" }).click();
    await expect(dialog.getByRole("radio", { name: /Savings.*Rp3\.000\.000/ })).toBeChecked();
    await dialog.getByRole("radio", { name: /^Emergency fund/ }).check();
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Confirm using the emergency fund");
    await dialog.getByLabel("I understand this lowers my emergency fund.").check();
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row).toContainText("Emergency fund");
    await f.page.goto("/app/money-plan");
    await expect(f.page.getByTestId("pocket-savings")).toContainText("Rp3.000.000");
    await expect(f.page.getByTestId("pocket-emergency")).toContainText("Rp4.200.000");
    expect(f.unexpected).toEqual([]);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Pockets on the Free plan in Indonesian: free to use, payday is Pro, privacy hides amounts", async ({
  browser,
}) => {
  const f = await fixture(browser, { plan: "free", lang: "id" });
  try {
    await f.asUser(() =>
      f.db.query("select public.set_pockets(5000000,3000000,0,0,gen_random_uuid())"),
    );
    await f.page.setViewportSize({ width: 360, height: 800 });
    await f.page.goto("/app");
    await expect(f.page.getByTestId("home-banner")).toContainText("Naik ke Lifetime Pro");
    await f.context.addInitScript((id) => {
      localStorage.setItem("maylis.privacy." + id, "1");
    }, f.uid);
    await f.page.goto("/app/money-plan");
    await expect(f.page.getByTestId("pocket-savings")).toContainText("••••••");
    await expect(f.page.getByTestId("pocket-section")).not.toContainText("Rp");
    await expect(f.page.getByTestId("payday-card").getByTestId("upgrade-card")).toBeVisible();
    await expect(f.page.getByLabel("Tanggal gajian")).toHaveCount(0);
    await f.page.getByLabel("Harga").fill("100000");
    await expect(f.page.getByTestId("buy-tabungan")).not.toContainText("Rp");
    await expect(f.page.getByTestId("buy-tabungan").getByRole("button")).toBeEnabled();
    expect(f.unexpected).toEqual([]);
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

for (const theme of ["light", "dark"] as const)
  test(`Every screen fits 360 to 430 pixels in the ${theme} theme`, async ({ browser }) => {
    test.setTimeout(180_000);
    const fits = async (page: import("@playwright/test").Page, name: string) => {
      for (const width of [360, 390, 430]) {
        await page.setViewportSize({ width, height: 844 });
        const clipped = await page.evaluate(() =>
          [...document.querySelectorAll("body *")]
            .filter((el) => {
              const box = el.getBoundingClientRect();
              return box.width > 0 && (box.right > innerWidth + 0.5 || box.left < -0.5);
            })
            .map((el) => `${el.tagName}.${el.getAttribute("class")}`),
        );
        expect(clipped, `${name} at ${width}px`).toEqual([]);
        if (width === 390) await screenshot(page, `${theme}-${name}`);
      }
    };
    const guest = await fixture(browser, { anonymous: true, theme, lang: "id" });
    try {
      for (const [path, name] of [
        ["/", "landing"],
        ["/login", "login"],
      ] as const) {
        await guest.page.goto(path);
        await expect(guest.page.locator("h1").last()).toBeVisible();
        await fits(guest.page, name);
      }
    } finally {
      await guest.close();
    }
    const f = await fixture(browser, { theme, lang: "id" });
    try {
      await f.asUser(() =>
        f.db.query("select public.set_pockets(5000000,3000000,0,0,gen_random_uuid())"),
      );
      for (const [path, name] of [
        ["/app", "home"],
        ["/app/accounts", "accounts"],
        ["/app/transactions", "activity"],
        ["/app/settings", "settings"],
        ["/app/report", "report"],
        ["/app/money-plan", "pockets"],
      ] as const) {
        await f.page.goto(path);
        await expect(f.page.locator("main h1").first()).toBeVisible();
        await expect(f.page.locator("main [role=status]")).toHaveCount(0);
        if (name === "home") await expect(f.page.getByTestId("home-pockets")).toBeVisible();
        if (name === "pockets") await f.page.getByLabel("Harga").fill("800000");
        await fits(f.page, name);
      }
      await f.page.getByTestId("buy-tabungan").getByRole("button").click();
      await expect(f.page.getByTestId("source-effect")).toBeVisible();
      await f.page.waitForTimeout(300); // dialog fade-in
      await fits(f.page, "entry");
      expect(f.pageErrors).toEqual([]);
    } finally {
      await f.close();
    }
  });

test("Motion: cards appear on scroll, the menu pill follows, feedback shows, nothing jumps", async ({
  browser,
}) => {
  const f = await fixture(browser);
  try {
    await f.page.setViewportSize({ width: 390, height: 844 });
    await f.page.addInitScript(() => {
      const w = window as unknown as { shift: number };
      w.shift = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
        })[])
          if (!e.hadRecentInput) w.shift += e.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    const shift = () => f.page.evaluate(() => (window as unknown as { shift: number }).shift);
    const waiting = f.page.locator('[data-reveal="wait"]');

    await f.page.goto("/app/report");
    await expect(f.page.getByTestId("total-wealth")).toBeVisible();
    await expect.poll(() => waiting.count()).toBeGreaterThan(0);
    // Scrolling through the page reveals everything; nothing stays hidden.
    const height = await f.page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y <= height; y += 400) {
      await f.page.evaluate((top) => window.scrollTo(0, top), y);
      await f.page.waitForTimeout(60);
    }
    await expect(waiting).toHaveCount(0);
    await expect(f.page.locator('[data-reveal="in"]')).toHaveCount(0);
    expect(await shift()).toBeLessThan(0.1);

    // A new page opens at the top at once, and the pill slides to its item.
    const pill = f.page.locator(".mobile-nav .nav-pill");
    const left = async () => (await pill.boundingBox())!.x;
    const before = await left();
    await f.page
      .getByRole("navigation", { name: "Mobile navigation" })
      .getByRole("link", { name: "Pockets" })
      .click();
    await expect(f.page.getByTestId("pocket-section")).toBeVisible();
    expect(await f.page.evaluate(() => window.scrollY)).toBe(0);
    await expect.poll(left).toBeGreaterThan(before + 250);

    await f.page.goto("/app");
    await expect(f.page.getByRole("heading", { name: "Recent transactions" })).toBeVisible();
    await expect(f.page.locator(".row-added")).toHaveCount(0);
    await f.page.waitForTimeout(800);
    expect(await shift()).toBeLessThan(0.1);
    // A recorded entry is pointed out in the list.
    await f.page.getByTestId("hub-add-expense").click();
    const dialog = f.page.getByRole("dialog");
    await dialog.locator("#entry-amount").fill("12000");
    await dialog.locator("#entry-category").click();
    await f.page.getByRole("option", { name: "Shopping", exact: true }).click();
    await dialog.getByRole("button", { name: "Save expense" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(f.page.locator(".row-added")).toHaveCount(1);
    await expect(f.page.getByTestId("hub-total-money").locator(".value-changed")).toHaveText(
      "Rp12.138.000",
    );
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});

test("Motion: reduced motion shows everything at once and runs no animation", async ({
  browser,
}) => {
  const f = await fixture(browser);
  try {
    await f.page.emulateMedia({ reducedMotion: "reduce" });
    for (const path of ["/app", "/app/report", "/app/money-plan"]) {
      await f.page.goto(path);
      await expect(f.page.locator("main h1").first()).toBeVisible();
      await expect(f.page.locator("main [role=status]")).toHaveCount(0);
      await expect(f.page.locator("[data-reveal]")).toHaveCount(0);
      expect(
        await f.page.evaluate(
          () => document.getAnimations().filter((a) => a instanceof CSSAnimation).length,
        ),
        path,
      ).toBe(0);
    }
    expect(f.pageErrors).toEqual([]);
  } finally {
    await f.close();
  }
});
