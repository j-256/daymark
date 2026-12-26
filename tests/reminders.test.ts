import { expect, it } from "vitest";
import { newReminder, planReminders, type ReminderTracker } from "../src/client/reminders";
import { deliveryWindow, nextOccurrence } from "../src/shared/recurrence";

const item: ReminderTracker = {
  id: "plant",
  value: {
    name: "Water plants",
    slots: [{ id: "one", name: "Morning", time: "08:00" }],
    schedule: "daily",
    category: "Home",
    weekdays: [],
    order: 0,
    pinned: true,
    archived: false,
  },
};
const now = Date.parse("2026-12-26T08:01:00Z");
const rule = newReminder(item);

it("deduplicates recurrence rules while keeping disclosure separate per reminder", () => {
  const privateOnly = planReminders([rule], [item]);
  expect(JSON.stringify(privateOnly)).not.toMatch(/plant|Morning/);
  const plan = planReminders([rule, { ...rule, id: "two", details: true }], [item]);
  expect(plan.rules).toEqual(privateOnly.rules);
  expect(plan.rules).toEqual([{ time: "08:00", cadence: "daily" }]);
  expect(plan.notices[0]).not.toHaveProperty("title");
  expect(plan.notices[1]).toMatchObject({ title: "Water plants", body: "Morning · 08:00" });
});

it("schedules chosen weekdays and intervals in local calendar days", () => {
  const dates = planReminders(
    [
      { ...rule, cadence: "weekdays", weekdays: [1, 3] },
      { ...rule, cadence: "interval", start: "2026-12-25", interval: 3 },
    ],
    [item],
  ).notices.map((notice) => {
    let time = now;
    return Array.from({ length: 3 }, () => {
      time = nextOccurrence(notice.rule, "UTC", time);
      return new Date(time).toISOString().slice(0, 10);
    });
  });
  expect(dates).toEqual([
    ["2026-12-28", "2026-12-30", "2027-01-04"],
    ["2026-12-28", "2026-12-31", "2027-01-03"],
  ]);
});

it("pauses reminders when the tracker is missing, archived, or its slot retired", () => {
  expect(planReminders([rule], []).rules).toEqual([]);
  for (const overrides of [{ archived: true }, { slots: [] }])
    expect(planReminders([rule], [{ ...item, value: { ...item.value, ...overrides } }])).toEqual({
      rules: [],
      notices: [],
    });
});

it("keeps local times across DST and skips missing minutes without repeating a folded hour", () => {
  const next = (time: string, after: string) =>
    new Date(
      nextOccurrence({ cadence: "daily", time }, "America/Chicago", Date.parse(after)),
    ).toISOString();
  expect(next("08:00", "2027-03-13T14:00Z")).toBe("2027-03-14T13:00:00.000Z");
  expect(next("02:30", "2027-03-13T08:30Z")).toBe("2027-03-15T07:30:00.000Z");
  expect(next("01:30", "2027-11-07T05:00Z")).toBe("2027-11-07T06:30:00.000Z");
  expect(next("01:30", "2027-11-07T06:30Z")).toBe("2027-11-08T07:30:00.000Z");
});

it("handles distant interval starts and skipped dates without replaying stale previews", () => {
  const interval = {
    cadence: "interval" as const,
    interval: 180,
    start: "2028-01-01",
    time: "07:00",
  };
  const first = nextOccurrence(interval, "Asia/Kathmandu", now);
  expect(new Date(first).toISOString()).toBe("2028-01-01T01:15:00.000Z");
  const future = nextOccurrence(interval, "Asia/Kathmandu", first);
  const current = { rule: interval };
  const previous = { rule: { ...interval, time: "06:59" } };
  const window = deliveryWindow([current, previous], "Asia/Kathmandu", future + 1000);
  expect(window.due).toEqual([current]);
  expect(window.next).toBeGreaterThan(future);
  expect(deliveryWindow([current], "Asia/Kathmandu", future + 300000).due).toEqual([]);
});
