import { expect, type Page, test } from "@playwright/test";
import { ORIGIN } from "./origin";

async function settings(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "All settings...", exact: true }).click();
}
async function tracker(page: Page, name: string) {
  await page.getByRole("button", { name: "Add tracker", exact: true }).first().click();
  await page.getByLabel("Tracker name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Save tracker", exact: true }).click();
  await expect(page.locator(".log-row").filter({ hasText: name })).toBeVisible();
}

test("undoes a new tracker on Today and restores it from the archive", async ({ page }) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await tracker(page, "Eye drops");
  await button("Undo").click();
  await expect(page.locator(".log-row")).toHaveCount(0);
  await button("View archived trackers").click();
  await expect(button("Restore Eye drops")).toHaveText("Restore");
  await button("Restore Eye drops").click();
  await button("Today").click();
  await expect(page.locator(".log-row")).toContainText("Eye drops");
  await button("Trackers").click();
  await page.getByLabel("Show archived trackers").uncheck();
  await expect(button("Archive Eye drops")).toHaveText("Archive");
  await button("Archive Eye drops").click();
  await expect(page.locator(".tracker-row")).toHaveCount(0);
  await button("Undo").click();
  await expect(page.locator(".tracker-row")).toContainText("Eye drops");
});

test("archives a selection offline and undoes the entire batch without losing entries", async ({
  page,
  context,
}) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const rows = page.locator(".tracker-row .item-name");
  const names = ["Eye drops", "Change sheets", "Workout"];
  await page.goto("/");
  for (const name of names) await tracker(page, name);
  await page.locator(".log-row").first().locator(".status-button").click();
  await expect(page.locator(".status-button").first()).toHaveAttribute("data-state", "confirmed");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await button("Trackers").click();
  await button("Select trackers").click();
  await button("Select all").click();
  await button("Cancel").click();
  await expect(rows).toHaveText(names);
  await button("Select trackers").click();
  await expect(button("Archive selected")).toBeDisabled();
  await button("Select all").click();
  await page.getByRole("checkbox", { name: "Select Change sheets" }).uncheck();
  await button("Archive 2").click();
  await expect(rows).toHaveText(["Change sheets"]);
  await button("Undo").click();
  await expect(rows).toHaveText(names);
  await button("Today").click();
  await expect(page.locator(".status-button").first()).toHaveAttribute("data-state", "confirmed");
  await button("Trackers").click();
  await button("Select trackers").click();
  await button("Select all").click();
  await button("Archive 3").click();
  await expect(rows).toHaveCount(0);
  await page.reload();
  await page.getByLabel("Show archived trackers").check();
  await expect(rows).toHaveText(names);
  await button("Select trackers").click();
  await button("Select all").click();
  await button("Restore 3").click();
  await expect(rows).toHaveCount(0);
  await button("Today").click();
  await expect(page.locator(".status-button").first()).toHaveAttribute("data-state", "confirmed");
});

test("archiving the final tracker in a category leaves other trackers visible", async ({
  page,
}) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await tracker(page, "Workout");
  await button("Add tracker").first().click();
  await page.getByLabel("Tracker name", { exact: true }).fill("Eye drops");
  await page.getByLabel("Category", { exact: true }).fill("Health");
  await button("Save tracker").click();
  await page.getByLabel("Filter category").selectOption("Health");
  await button("Trackers").click();
  await button("Archive Eye drops").click();
  await expect(page.locator(".tracker-row .item-name")).toHaveText(["Workout"]);
  await button("Today").click();
  await expect(page.locator(".log-row")).toContainText("Workout");
});

test("deletes only the selected category and its journal offline after confirmation", async ({
  page,
  context,
}) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const requests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) requests.push(request.url());
  });
  await page.goto("/");
  await tracker(page, "Workout");
  for (const name of ["Laundry", "Vacuum"]) {
    await button("Add tracker").first().click();
    await page.getByLabel("Tracker name", { exact: true }).fill(name);
    await page.getByLabel("Category", { exact: true }).fill("Home");
    await button("Save tracker").click();
    await page.locator(".log-row").filter({ hasText: name }).locator(".status-button").click();
  }
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await button("Trackers").click();
  await button("Delete Laundry").click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".tracker-row")).toHaveCount(3);
  await button("Select trackers").click();
  await page.getByLabel("Select by category").selectOption({ label: "Home" });
  await button("Select all").click();
  await button("Delete 2").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("2 entries");
  await expect(dialog).not.toContainText("Workout");
  await button("Delete permanently").click();
  await expect(page.locator(".tracker-row .item-name")).toHaveText(["Workout"]);
  await expect(button("Undo")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".tracker-row .item-name")).toHaveText(["Workout"]);
  await button("Journal").click();
  await expect(page.locator("main")).not.toContainText(/Laundry|Vacuum/);
  expect(requests).toEqual([]);
});

test("local tracking makes no API calls on startup, writes, idle, focus, or reconnect", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) requests.push(request.url());
  });
  await page.clock.install();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
  await expect(page.getByTestId("local-status")).toHaveText("On this device");
  await tracker(page, "Local pills");
  const status = page
    .locator(".log-row")
    .filter({ hasText: "Local pills" })
    .locator(".status-button");
  await status.click();
  await expect(status).toHaveAttribute("data-state", "confirmed");
  await page.clock.runFor(61000);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await settings(page);
  await expect(page.getByRole("button", { name: "Export backup", exact: true })).toBeEnabled();
  expect(requests).toEqual([]);
});

test("cached public navigation stays on device and local history survives offline reload", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await tracker(page, "Offline chore");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const serverNavigations: string[] = [];
  await context.route("**/*", (route) => {
    if (route.request().isNavigationRequest()) serverNavigations.push(route.request().url());
    return route.continue();
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
  expect(serverNavigations).toEqual([]);
  await context.setOffline(true);
  await page.reload();
  const status = page
    .locator(".log-row")
    .filter({ hasText: "Offline chore" })
    .locator(".status-button");
  await status.click();
  await expect(status).toHaveAttribute("data-state", "confirmed");
  await page.reload();
  await expect(status).toHaveAttribute("data-state", "confirmed");
  await page.getByRole("button", { name: "Weeks", exact: true }).click();
  await expect(page.locator(".week-row").filter({ hasText: "Offline chore" })).toBeVisible();
  await settings(page);
  await expect(page.getByRole("button", { name: "Export backup", exact: true })).toBeEnabled();
  await context.setOffline(false);
  await page.goto("/admin");
  expect(serverNavigations.some((url) => new URL(url).pathname === "/admin")).toBe(true);
});

test("exports local history and restores it into a fresh browser without an account", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await tracker(page, "Portable chore");
  await page
    .locator(".log-row")
    .filter({ hasText: "Portable chore" })
    .locator(".status-button")
    .click();
  await settings(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export backup", exact: true }).click();
  const path = await (await download).path();
  if (!path) throw new Error("Backup download is unavailable");
  const context = await browser.newContext();
  try {
    const other = await context.newPage();
    await other.goto("/");
    await settings(other);
    await other.getByLabel("Import backup", { exact: true }).setInputFiles(path);
    await expect(other.getByRole("status")).toHaveText("2 edits imported");
    await other.getByLabel("Import backup", { exact: true }).setInputFiles(path);
    await expect(other.getByRole("status")).toHaveText("0 edits imported");
    await other.getByRole("button", { name: "Today", exact: true }).click();
    await expect(
      other.locator(".log-row").filter({ hasText: "Portable chore" }).locator(".status-button"),
    ).toHaveAttribute("data-state", "confirmed");
  } finally {
    await context.close();
  }
});

test("keeps local and invited account history separate until an explicit backup import", async ({
  page,
  request,
}) => {
  const password = "local-browser-test-password-123!";
  const headers = { Origin: ORIGIN };
  if ((await (await request.get("/api/admin/bootstrap")).json()).setupRequired)
    expect(
      (
        await request.post("/api/admin/bootstrap", { headers, data: { name: "Owner", password } })
      ).ok(),
    ).toBe(true);
  expect(
    (
      await request.post("/api/auth/sign-in/email", {
        headers,
        data: { email: "owner@example.com", password },
      })
    ).ok(),
  ).toBe(true);
  const email = `local-transition-${crypto.randomUUID()}@example.com`;
  expect(
    (
      await request.post("/api/admin/accounts", {
        headers,
        data: { email, name: "Invited user", password },
      })
    ).status(),
  ).toBe(201);
  await page.goto("/");
  await tracker(page, "Local only");
  await settings(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export backup", exact: true }).click();
  const path = await (await download).path();
  if (!path) throw new Error("Backup download is unavailable");
  await page.getByRole("button", { name: "Sign in for sync", exact: true }).first().click();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByTestId("sync-status")).toHaveText("Synced");
  await expect(page.locator(".log-row")).toHaveCount(0);
  await tracker(page, "Account only");
  await expect(page.getByTestId("sync-status")).toHaveText("Synced");
  await settings(page);
  await page.getByLabel("Import backup", { exact: true }).setInputFiles(path);
  await expect(page.getByRole("alert")).toContainText("another workspace");
  await page.getByLabel("Import from another workspace", { exact: true }).check();
  await page.getByLabel("Import backup", { exact: true }).setInputFiles(path);
  await expect(page.getByRole("status")).toHaveText("1 edits imported");
  await expect(page.getByTestId("sync-status")).toHaveText("Synced");
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(page.locator(".log-row")).toHaveCount(2);
  await settings(page);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByTestId("local-status")).toBeVisible();
  await expect(page.locator(".log-row").filter({ hasText: "Local only" })).toBeVisible();
  await expect(page.locator(".log-row").filter({ hasText: "Account only" })).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".log-row")).toHaveCount(1);
  const paths = await page.evaluate(async () => {
    const entries = await Promise.all(
      (await caches.keys()).map(async (key) =>
        (await (await caches.open(key)).keys()).map((request) => new URL(request.url).pathname),
      ),
    );
    return entries.flat();
  });
  expect(paths.some((path) => path.startsWith("/api/") || path.startsWith("/admin"))).toBe(false);
});

test("a late repeat starts its next interval on the actual completion day", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-10-01T12:00:00"));
  await page.goto("/");
  await page.getByRole("button", { name: "Add tracker", exact: true }).first().click();
  await page.getByLabel("Tracker name", { exact: true }).fill("Water the plant");
  await page.getByRole("combobox", { name: "Schedule", exact: true }).selectOption("interval");
  await page.getByRole("spinbutton").fill("7");
  await page.getByRole("button", { name: "Save tracker" }).click();
  const row = page.locator(".log-row").filter({ hasText: "Water the plant" });
  await expect(row).toContainText("Due today");
  const mark = row.locator(".status-button");
  await mark.click();
  await expect(row).toContainText("Next due 2026-10-08");
  await expect(page.locator(".summary strong")).toHaveText("1/1");
  await page.clock.setFixedTime(new Date("2026-10-10T12:00:00"));
  await page.reload();
  await expect(row).toContainText("Due since 2026-10-08");
  await mark.click();
  await expect(row).toContainText("Next due 2026-10-17");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(row).toContainText("Due since 2026-10-08");
});

test("distinguishes off-day logging and shows today's extras once per tracker", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-10-23T12:00:00"));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Add tracker").first().click();
  await page.getByLabel("Tracker name").fill("Strength");
  await page.getByRole("combobox", { name: "Schedule" }).selectOption("weekdays");
  for (const day of ["Tuesday", "Thursday", "Friday"]) await page.getByLabel(day).uncheck();
  await page.getByLabel("Slot name 1").fill("Morning");
  await button("Add time slot").click();
  await page.getByLabel("Slot name 2").fill("Evening");
  await button("Save tracker").click();
  await tracker(page, "Stretch");
  const summary = page.locator(".summary strong");
  const off = page.locator(".log-row").filter({ hasText: "Strength" });
  await expect(off.first()).toContainText("Off today / Mon, Wed");
  await expect(page.locator(".log-row").last()).toContainText("Due today");
  await off.first().locator(".status-button").click();
  await expect(summary).toHaveText("0/1");
  await button("Scheduled only").click();
  await expect(off).toHaveCount(0);
  await page.locator(".log-row .status-button").click();
  await expect(summary).toHaveText("1/1");
  await button("Show all").click();
  for (const time of ["12:30", "09:10"]) {
    await button("Log another occurrence").click();
    await button("Strength").click();
    await page.getByLabel("Time (optional)").fill(time);
    await button("Log occurrence").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  const extras = page.locator(".today-extras");
  await expect(extras).toHaveCount(1);
  await expect(extras).toContainText("2 extras today / Latest 12:30");
  await expect(summary).toHaveText("1/1");
  await expect(off.last().locator(".status-button")).toHaveAttribute("data-state", "unknown");
  expect(await page.locator("main").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await extras.click();
  await expect(page.getByRole("dialog").locator("article")).toHaveCount(3);
  await button("Close").click();
  await button("Trackers").click();
  await expect(page.locator(".tracker-row").first()).toContainText("Mon, Wed");
});
