import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { type Backup, createBackup } from "../../src/client/backup";
import { LOCAL_WORKSPACE_ID } from "../../src/client/storage";
import { materialize, type Operation, operation, type Tracker } from "../../src/shared/model";

test.use({ locale: "en-US", timezoneId: "America/Los_Angeles" });
const day = "2024-02-29";
const december = "2023-12-31";
const tracker: Tracker = {
  name: "Garden",
  category: "Home",
  archived: false,
  pinned: false,
  order: 1,
  schedule: "daily",
  weekdays: [],
  slots: [{ id: "am", name: "Morning", time: "" }],
};
const garden = operation([], "tracker", "plants", tracker);
const retired = operation([garden], "tracker", "plants", {
  ...tracker,
  archived: true,
  slots: [{ id: "pm", name: "Evening", time: "" }],
});
const walk = operation([], "tracker", "walk", { ...tracker, name: "Walk" });
const entry = (id: string, date: string, note: string) =>
  operation([], "entry", `${id}/${date}/am`, { state: "confirmed", occurredAt: null, note });
const extra = operation([], "event", "walk-again", {
  trackerId: "walk",
  day,
  occurredAt: "2024-02-29T01:12:34.567Z",
  note: "After lunch",
  deleted: false,
  inventory: { itemId: "supply", quantity: 1500 },
});

async function openJournal(page: Page, operations: Operation[]) {
  const backup = await createBackup(LOCAL_WORKSPACE_ID, operations);
  await page.goto("/#settings");
  await page.getByLabel("Import backup", { exact: true }).setInputFiles({
    name: "journal.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(page.getByRole("status")).toHaveText(`${operations.length} edits imported`);
  await page.getByRole("button", { name: "Journal", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Journal" })).toBeVisible();
}

test("searches hidden history and jumps between matching months, days, and all dates", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) requests.push(request.url());
  });
  await openJournal(page, [
    garden,
    retired,
    walk,
    extra,
    entry("plants", day, "Moved [basil] inside"),
    entry("plants", "2024-02-01", "Watered"),
    entry("plants", december, "Bought [Basil] seeds"),
    entry("walk", "2024-01-12", "Park"),
  ]);
  const search = page.getByRole("searchbox", { name: "Search journal" });
  const month = page.getByRole("combobox", { name: "Journal month" });
  const rows = page.locator(".journal-entry");
  await expect(rows).toHaveCount(5);
  await expect(page.getByRole("button", { name: /Feb 29, 2024, 2 entries/ })).toBeVisible();
  await search.fill("[BASIL] morning");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Morning / Retired slot / Archived");
  await expect(rows.first().locator(".history-note mark")).toHaveText("[basil]");
  await expect(page).toHaveURL(/\/#journal$/);
  await expect(month.locator("option")).toHaveCount(2);
  await page.getByRole("button", { name: "Previous month with entries" }).click();
  await expect(month).toHaveValue("2023-12");
  await expect(rows).toHaveCount(1);
  await expect(rows).toHaveText(/Bought/);
  await page.getByRole("button", { name: "Next month with entries" }).click();
  await expect(rows).toHaveText(/Moved/);
  const leapDay = page.getByRole("button", { name: /Feb 29, 2024, 1 entry/ });
  await leapDay.click();
  await expect(leapDay).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /Show full day/ }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("After lunch");
  await expect(rows.last()).toContainText("Match");
  await page.getByRole("button", { name: /Matches only/ }).click();
  await expect(rows).toHaveCount(1);
  await expect(search).toHaveValue("[BASIL] morning");
  await rows.getByRole("button", { name: /Edit Garden/ }).click();
  await page.getByRole("textbox", { name: "Notes", exact: true }).fill("Moved [basil] outside");
  await page.getByRole("button", { name: "Save entry" }).click();
  await expect(rows).toContainText("outside");
  await expect(search).toHaveValue("[BASIL] morning");
  await expect(leapDay).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "All dates", exact: true }).click();
  await expect(rows).toHaveCount(2);
  await page.getByLabel("Journal tracker").selectOption("walk");
  await expect(page.getByText(/No matching entries/)).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(rows).toHaveCount(5);
  await month.selectOption("2024-01");
  await expect(rows).toHaveText(/Park/);
  expect(requests).toEqual([]);
});

test("edits an extra offline without changing its identifier, timestamp, or recorded stock use", async ({
  page,
  context,
}) => {
  const inventory = operation([], "inventory", "supply", {
    name: "Supply",
    unit: "tablets",
    lowStock: 0,
    archived: false,
  });
  const linked = operation([walk], "tracker", "walk", {
    ...tracker,
    name: "Walk",
    inventory: { itemId: "supply", quantity: 3000 },
  });
  await openJournal(page, [walk, linked, inventory, extra, entry("walk", day, "Early")]);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await page.getByLabel("Entry type").selectOption("extra");
  await page.getByRole("button", { name: /Edit Walk, Extra occurrence/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Stock use: 1.5 tablets");
  await expect(dialog.getByLabel("Date", { exact: true })).toHaveAttribute("readonly", "");
  await dialog.getByRole("textbox", { name: "Notes", exact: true }).fill("Two laps");
  await dialog.getByRole("button", { name: "Save entry" }).click();
  await expect(page.locator(".journal-entry")).toHaveText(/Two laps/);
  await page.reload();
  await expect(page.locator(".journal-entry")).toHaveCount(2);
  await expect(page.getByText("Two laps")).toBeVisible();
  await page.getByTestId("local-status").click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export backup", exact: true }).click();
  const path = await (await downloading).path();
  if (!path) throw new Error("Missing journal backup");
  const { operations } = JSON.parse(readFileSync(path, "utf8")) as Backup;
  const edits = operations.filter((op) => op.kind === "event");
  expect(edits).toHaveLength(2);
  expect(edits.find((op) => op.id !== extra.id)).toMatchObject({
    parents: [extra.id],
    key: extra.key,
    value: { ...extra.value, note: "Two laps" },
  });
  expect(materialize(operations).get("event/walk-again")?.conflict).toBe(false);
});

test("starts review at the selected disputed record and refreshes after resolution", async ({
  page,
}) => {
  await openJournal(page, [
    walk,
    entry("walk", day, "North"),
    entry("walk", day, "South"),
    entry("walk", december, "East"),
    entry("walk", december, "West"),
  ]);
  await page.getByLabel("Entry type").selectOption("conflict");
  const rows = page.locator(".journal-entry");
  await expect(rows).toHaveCount(2);
  await expect(page.getByText("East")).toHaveCount(0);
  const dialog = page.getByRole("dialog");
  await rows
    .first()
    .getByRole("button", { name: /Review Walk/ })
    .click();
  await expect(dialog).toContainText(day);
  await dialog.getByRole("button", { name: "Close" }).click();
  await rows
    .last()
    .getByRole("button", { name: /Review Walk/ })
    .click();
  await expect(dialog).toContainText(december);
  await expect(dialog).toContainText("West");
  await dialog.getByRole("article").filter({ hasText: "East" }).getByRole("button").click();
  await expect(dialog).toContainText(day);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(rows).toHaveCount(1);
  await page.getByLabel("Entry type").selectOption("confirmed");
  await expect(rows).toContainText("East");
});

test("paginates the whole history, supports keyboard date selection, and fits narrow layouts", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2024-01-31T19:00:00Z"));
  await page.setViewportSize({ width: 320, height: 640 });
  const history = Array.from({ length: 31 }, (_, i) =>
    entry(
      "plants",
      `2024-01-${String(i + 1).padStart(2, "0")}`,
      i === 0 ? "First" : "B".repeat(160),
    ),
  );
  await openJournal(page, [garden, ...history]);
  const rows = page.locator(".journal-entry");
  await expect(page.getByText("First", { exact: true })).toHaveCount(0);
  await expect(rows.first()).toBeInViewport();
  await page.getByRole("button", { name: "Show older entries" }).click();
  await expect(page.getByText("First", { exact: true })).toBeVisible();
  const search = page.getByRole("searchbox");
  await search.fill("First");
  await expect(rows).toHaveCount(1);
  const toggle = page.getByRole("button", { name: "Calendar", exact: true });
  await toggle.click();
  const today = page.locator('.journal-date[aria-current="date"]');
  await expect(today).toHaveText("31");
  await expect(today.locator(".journal-dots")).toHaveCount(0);
  await search.clear();
  await expect(today.locator(".journal-dots")).toBeVisible();
  const first = page.getByRole("button", { name: /Jan 1, 2024, 1 entry/ });
  await first.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: /Jan 8, 2024/ })).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(page.locator(".journal-summary p")).toBeFocused();
  await expect(page.locator(".journal-summary")).toBeInViewport();
  await expect(rows).toBeInViewport();
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Jan 31, 2024/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  for (const width of [320, 390, 768, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator("html")).toHaveAttribute(
      "data-layout-size",
      width < 600 ? "compact" : width < 900 ? "medium" : "wide",
    );
    for (const selector of ["main", ".tabs", ".journal-entry", ".journal-grid"]) {
      expect(
        await page.locator(selector).evaluate((node) => node.scrollWidth <= node.clientWidth),
        selector,
      ).toBe(true);
    }
  }
});

test("preserves competing edits to one extra occurrence across open tabs", async ({
  page,
  context,
}) => {
  await openJournal(page, [walk, extra]);
  const other = await context.newPage();
  await other.goto("/#journal");
  const edit = (tab: Page) => tab.getByRole("button", { name: /Edit Walk, Extra occurrence/ });
  await edit(page).click();
  await edit(other).click();
  const notes = (tab: Page) => tab.getByRole("textbox", { name: "Notes", exact: true });
  await notes(page).fill("River loop");
  await notes(other).fill("Hill loop");
  await page.getByRole("button", { name: "Save entry" }).click();
  await expect(other.locator(".journal-entry")).toContainText("River loop");
  await expect(notes(other)).toHaveValue("Hill loop");
  await other.getByRole("button", { name: "Save entry" }).click();
  await expect(page.locator(".journal-entry")).toHaveAttribute("data-state", "conflict");
  await page.getByRole("button", { name: /Review Walk, Extra occurrence/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("River loop");
  await expect(dialog).toContainText("Hill loop");
  await dialog.getByRole("article").filter({ hasText: "Hill loop" }).getByRole("button").click();
  await expect(other.locator(".journal-entry")).toHaveText(/Hill loop/);
  await expect(other.locator(".journal-entry")).toHaveAttribute("data-state", "confirmed");
});

test("keeps the local clock date when correcting a slot and an extra after travel", async ({
  page,
}) => {
  const late = operation([], "entry", "walk/2024-02-27/am", {
    state: "confirmed",
    note: "Before travel",
    occurredAt: "2024-02-28T09:20:00.000Z",
  });
  await openJournal(page, [walk, late, extra]);
  const dialog = page.getByRole("dialog");
  for (const [label, clock, instant] of [
    ["Morning", "01:30", "2024-02-28T09:30:00.000Z"],
    ["Extra occurrence", "17:22", "2024-02-29T01:22:00.000Z"],
  ]) {
    const row = page.locator(".journal-entry").filter({ hasText: label });
    await expect(row.locator("time")).toContainText("2024-02-28");
    await row.getByRole("button").click();
    await expect(dialog).toContainText("2024-02-28");
    await dialog.getByLabel("Time (optional)").fill(clock);
    await dialog.getByRole("button", { name: "Save entry" }).click();
    await expect(row.locator("time")).toHaveAttribute("datetime", instant);
  }
});

test("separates the Today shortcut from dated history, including retired slots and extras", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2024-03-01T18:00:00Z"));
  const morning = operation([walk], "tracker", "walk", { ...tracker, name: "Walk", pinned: true });
  await openJournal(page, [
    walk,
    morning,
    extra,
    garden,
    retired,
    entry("plants", day, "Retired note"),
  ]);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Today").click();
  await page.locator(".log-row .item-copy").click();
  await expect(button("Edit today / Morning")).toBeVisible();
  await button("Edit Walk, Extra occurrence, 2024-02-29").click();
  await expect(page.getByLabel("Date", { exact: true })).toHaveValue(day);
  await expect(page.getByRole("textbox", { name: "Notes" })).toHaveValue("After lunch");
  await button("Close").click();
  await button("Trackers").click();
  await page.getByLabel("Show archived trackers").check();
  await button("Recent history for Garden").click();
  await button("Edit Garden, Morning / Retired slot, 2024-02-29").click();
  await page.getByRole("textbox", { name: "Notes" }).fill("Corrected note");
  await button("Save entry").click();
  await button("Journal").click();
  await expect(page.getByText("Corrected note")).toBeVisible();
});
