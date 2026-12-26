import { expect, test } from "@playwright/test";

test("saves separate notification preferences, displays private and named alerts, and turns delivery off", async ({
  page,
  context,
}) => {
  const schedules: { endpoint: string; timeZone: string; rules: unknown[] }[] = [];

  await page.addInitScript(() => {
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    const subscription = {
      options: { applicationServerKey: null },
      endpoint: "https://web.push.apple.com/example",
      unsubscribe: async () => {
        localStorage.removeItem("test-subscription");
        return true;
      },
    };
    PushManager.prototype.subscribe = async (options) => {
      if (!options?.applicationServerKey || !options.userVisibleOnly)
        throw new Error("Invalid subscription");
      localStorage.setItem("test-subscription", "on");
      return subscription as PushSubscription;
    };
    PushManager.prototype.getSubscription = async () =>
      localStorage.getItem("test-subscription") ? (subscription as PushSubscription) : null;
  });
  await page.route("**/api/push", async (route) => {
    const req = route.request();
    if (req.method() === "GET") return route.fulfill({ json: { publicKey: "test" } });
    schedules.push(req.postDataJSON());
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto("/#trackers");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.getByRole("button", { name: "Add tracker", exact: true }).first().click();
  await page.getByLabel("Tracker name").fill("Water plants");
  await page.getByLabel("Slot name 1").fill("Morning");
  await page.getByRole("button", { name: "Save tracker" }).click();
  const bell = page.getByRole("button", { name: "Reminders for Water plants" });
  await bell.click();
  await page.getByLabel("Repeat").selectOption("weekdays");
  await expect(page.getByRole("button", { name: "Enable and save reminders" })).toBeDisabled();
  await page.getByLabel("Monday").check();
  await page.getByLabel("Repeat").selectOption("daily");
  await page.getByLabel("Show activity and slot").check();
  await page.getByRole("button", { name: "Add reminder", exact: true }).click();
  await expect(page.getByLabel("Show activity and slot").last()).not.toBeChecked();
  expect(schedules).toEqual([]);
  await page.getByRole("button", { name: "Enable and save reminders" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  expect(Object.keys(schedules[0]).sort()).toEqual(["endpoint", "rules", "timeZone"]);
  expect(schedules[0].rules).toEqual([{ cadence: "daily", time: "09:00" }]);
  expect(schedules[0].timeZone).toBeTruthy();
  expect(JSON.stringify(schedules)).not.toMatch(/Water|Morning/);
  await page.reload();
  await bell.click();
  await expect(page.getByLabel("Show activity and slot").first()).toBeChecked();
  await expect(page.getByLabel("Show activity and slot").last()).not.toBeChecked();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  expect(schedules).toHaveLength(1);
  const worker = context.serviceWorkers()[0];
  const displayed = await worker.evaluate(async () => {
    const scope = globalThis as unknown as EventTarget & {
      registration: ServiceWorkerRegistration;
    };
    const shown: { title: string; body?: string }[] = [];
    scope.registration.showNotification = async (title, options) => {
      shown.push({ title, body: options?.body });
    };
    // Advance only the worker clock, leaving the saved browser schedule untouched
    const realNow = Date.now;
    const future = new Date(realNow());
    future.setDate(future.getDate() + 365);
    future.setHours(9, 0, 1, 0);
    Date.now = () => future.getTime();
    try {
      await new Promise((resolve, reject) => {
        scope.dispatchEvent(
          Object.assign(new Event("push"), {
            waitUntil: (promise: Promise<void>) => promise.then(resolve, reject),
          }),
        );
      });
    } finally {
      Date.now = realNow;
    }
    return shown;
  });
  expect(displayed).toHaveLength(2);
  expect(displayed).toEqual(
    expect.arrayContaining([
      { title: "Water plants", body: "Morning" },
      { title: "Daymark", body: "Open Daymark to check in." },
    ]),
  );
  await worker.evaluate(async () => {
    const scope = globalThis as unknown as EventTarget & {
      registration: ServiceWorkerRegistration;
    };
    const notification = { close() {} };
    // Synthetic events have no user activation for WindowClient.focus
    const clients = (
      globalThis as unknown as {
        clients: { matchAll(options: { type: string }): Promise<object[]> };
      }
    ).clients;
    const windows = await clients.matchAll({ type: "window" });
    clients.matchAll = async () =>
      windows.map((client) => Object.assign(client, { focus: async () => client }));
    await new Promise((resolve, reject) => {
      scope.dispatchEvent(
        Object.assign(new Event("notificationclick"), {
          notification,
          waitUntil: (promise: Promise<void>) => promise.then(resolve, reject),
        }),
      );
    });
  });
  await expect(page).toHaveURL(/#today$/);
  await page.goto("/#trackers");
  await page.getByRole("button", { name: "Archive Water plants", exact: true }).click();
  await expect.poll(() => schedules.at(-1)?.rules).toEqual([]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => schedules.at(-1)?.rules.length).toBe(1);
  await page.getByRole("button", { name: "Delete Water plants", exact: true }).click();
  await page.getByRole("button", { name: "Delete permanently" }).click();
  await expect.poll(() => schedules.at(-1)?.rules).toEqual([]);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("daymark-reminders-local-workspace")))
    .toBe("[]");
  await page.goto("/#settings");
  await page.getByRole("button", { name: "Turn off notifications" }).click();
  await expect(page.getByText("Off for this device")).toBeVisible();
  expect(schedules.at(-1)?.rules).toEqual([]);
  expect(await page.evaluate(() => caches.has("daymark-reminders-v1"))).toBe(false);
});

test("explains blocked permission without trying to subscribe", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(Notification, "permission", { get: () => "denied" }),
  );
  await page.goto("/#settings");
  await expect(page.getByText(/Notifications are blocked/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Enable notifications" })).toHaveCount(0);
});
