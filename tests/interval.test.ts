import { expect, it } from "vitest";
import {
  completionsByTracker,
  due,
  intervalDueDay,
  materialize,
  operation,
  type Tracker,
} from "../src/shared/model";
import { validateTracker } from "../src/shared/validation";

const tracker: Tracker = {
  name: "Water",
  category: "Home",
  slots: [{ id: "default", name: "", time: "" }],
  schedule: "interval",
  intervalDays: 3,
  weekdays: [],
  pinned: true,
  archived: false,
  order: 0,
};
it("validates repeat settings on new and older tracker records", () => {
  expect(validateTracker(tracker)).toEqual(tracker);
  for (const days of [0, -1, 1.5, 3651, "7", undefined])
    expect(() => validateTracker({ ...tracker, intervalDays: days })).toThrow();
  const { intervalDays, ...daily } = { ...tracker, schedule: "daily" };
  expect(validateTracker(daily)).toEqual(daily);
  expect(() => validateTracker({ ...daily, intervalDays })).toThrow();
});

it("derives the next date from live completions across slots and extra logs", () => {
  const today = "2028-03-01";
  const entry = operation([], "entry", "plant/2028-02-27/morning", {
    state: "confirmed",
    note: "",
    occurredAt: null,
  });
  const skip = operation([], "entry", "plant/2028-02-28/evening", {
    state: "skipped",
    note: "",
    occurredAt: null,
  });
  const extra = operation([], "event", "extra", {
    trackerId: "plant",
    day: "2028-02-29",
    note: "",
    occurredAt: null,
    deleted: false,
  });
  const deleted = {
    ...extra,
    id: crypto.randomUUID(),
    parents: [extra.id],
    value: { ...extra.value, deleted: true },
  };
  const latest = (...ops: Parameters<typeof materialize>[0]) =>
    completionsByTracker(materialize(ops), today).get("plant");
  expect(due(tracker, today, latest())).toBe(true);
  expect(intervalDueDay(tracker, latest(entry, skip, extra), today)).toBe("2028-03-03");
  expect(due(tracker, today, latest(entry, skip, extra))).toBe(false);
  expect(due(tracker, today, latest(entry, skip, extra, deleted))).toBe(true);
  const conflicting = { ...deleted, parents: [] };
  expect(intervalDueDay(tracker, latest(entry, extra, conflicting), today)).toBeNull();
});
