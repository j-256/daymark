import { expect, it } from "vitest";
import {
  buildJournal,
  journalIndex,
  journalMatches,
  journalPage,
  monthDays,
  searchTerms,
} from "../src/client/journal";
import { materialize, type Operation, operation, type Tracker } from "../src/shared/model";

const tracker: Tracker = {
  name: "Herb garden",
  category: "Home",
  archived: false,
  pinned: false,
  order: 1,
  schedule: "daily",
  weekdays: [],
  slots: [{ id: "am", name: "Morning", time: "" }],
};
const first = operation([], "tracker", "herbs", tracker);
const archived = operation([first], "tracker", "herbs", {
  ...tracker,
  archived: true,
  slots: [{ id: "pm", name: "Evening", time: "19:00" }],
});
const other = operation([], "tracker", "orchid", { ...tracker, name: "Orchid" });
const extra = operation([], "event", "log", {
  trackerId: "herbs",
  day: "2024-02-29",
  occurredAt: "2024-03-01T01:10:00Z",
  deleted: false,
  note: "Moved [basil] inside",
});
const noted = operation([], "entry", "herbs/2024-02-29/am", {
  state: "unknown",
  note: "Check [Basil] later",
  occurredAt: null,
});
const skipped = operation([], "entry", "herbs/2023-12-31/pm", {
  state: "skipped",
  note: "",
  occurredAt: null,
});
const watered = operation([], "entry", "orchid/2024-02-29/am", {
  state: "confirmed",
  note: "Watered",
  occurredAt: "2024-02-29T21:30:00-05:00",
});
function journal(...ops: Operation[]) {
  return buildJournal(materialize(ops), ops);
}
const items = journal(first, archived, other, noted, watered, skipped, extra);
const filters = { trackerId: "", kind: "all" as const, query: "" };

it("keeps a single dated timeline with named retired slots and archived trackers", () => {
  expect(items.map((item) => [item.day, item.name, item.slotLabel, item.state])).toEqual([
    ["2024-02-29", "Orchid", "Morning", "confirmed"],
    ["2024-02-29", "Herb garden", "Extra occurrence", "confirmed"],
    ["2024-02-29", "Herb garden", "Morning / Retired slot", "unknown"],
    ["2023-12-31", "Herb garden", "Evening", "skipped"],
  ]);
  expect(items[2].tracker?.archived).toBe(true);
  expect(items[2].slot?.id).toBe("am");
});

it("matches every literal word across fields, with the same results for the calendar and list", () => {
  const matches = journalMatches(items, { ...filters, query: "  [bAsil]   GARDEN " });
  expect(matches.items.map((item) => item.key)).toEqual([extra.key, noted.key]);
  expect([...matches.days]).toEqual([["2024-02-29", 2]]);
  expect(matches.months).toEqual(["2024-02"]);
  expect(journalMatches(items, { ...filters, query: "morning check" }).items).toEqual([items[2]]);
  expect(journalMatches(items, { ...filters, query: ".*" }).items).toEqual([]);
  expect(searchTerms("   ")).toEqual([]);
  const all = journalMatches(items, filters);
  expect(all.months).toEqual(["2024-02", "2023-12"]);
  expect([...all.days]).toEqual([
    ["2024-02-29", 3],
    ["2023-12-31", 1],
  ]);
});

it("distinguishes scheduled states, notes, and extras when filtering by tracker", () => {
  const keys = (kind: Parameters<typeof journalMatches>[1]["kind"], trackerId = "") =>
    journalMatches(items, { ...filters, kind, trackerId }).items.map((item) => item.key);
  expect(keys("notes", "herbs")).toEqual([extra.key, noted.key]);
  expect(keys("confirmed")).toEqual([watered.key]);
  expect(keys("confirmed", "herbs")).toEqual([]);
  expect(keys("extra")).toEqual([extra.key]);
  expect(keys("unknown")).toEqual([noted.key]);
  expect(keys("skipped")).toEqual([skipped.key]);
});

it("omits deleted events, cleared entries, and stale text from superseded versions", () => {
  const removed = operation([extra], "event", extra.key, { ...extra.value, deleted: true });
  const cleared = operation([noted], "entry", noted.key, {
    state: "unknown",
    note: "",
    occurredAt: null,
  });
  expect(journal(first, noted, cleared, extra, removed)).toEqual([]);
});

it("keeps conflicts reviewable once per affected tracker and day without choosing a note or time", () => {
  const alternative = {
    ...extra,
    id: crypto.randomUUID(),
    value: { ...extra.value, note: "Outside" },
  };
  const moved = {
    ...alternative,
    id: crypto.randomUUID(),
    value: { ...alternative.value, day: "2024-03-01" },
  };
  const disputed = { ...watered, id: crypto.randomUUID(), value: noted.value };
  const rows = journal(first, other, extra, alternative, moved, watered, disputed);
  expect(rows.map((row) => [row.day, row.reviewKey])).toEqual([
    ["2024-03-01", "event/log"],
    ["2024-02-29", "event/log"],
    ["2024-02-29", "entry/orchid/2024-02-29/am"],
  ]);
  expect(rows.every((row) => row.state === "conflict" && !row.note && !row.occurredAt)).toBe(true);
  expect(journalMatches(rows, { ...filters, kind: "conflict" }).items).toHaveLength(3);
  expect(journalMatches(rows, { ...filters, kind: "extra" }).items).toHaveLength(0);
});

it("keeps records with missing or disputed tracker definitions separate from editable activity", () => {
  const competing = operation([], "tracker", "herbs", { ...tracker, name: "Basil" });
  expect(journal(first, competing, noted)[0]).toMatchObject({
    tracker: null,
    name: "Conflicting tracker",
    reviewKey: "tracker/herbs",
    note: "Check [Basil] later",
  });
  expect(journal(watered)[0]).toMatchObject({ tracker: null, name: "Missing tracker" });
});

it("uses Monday columns and recorded dates through leap days and year boundaries", () => {
  expect(monthDays("2024-01")[0]).toBe("2024-01-01");
  expect(monthDays("2024-02").slice(0, 4)).toEqual([null, null, null, "2024-02-01"]);
  expect(monthDays("2024-02").at(-1)).toBe("2024-02-29");
  expect(monthDays("1900-02").at(-1)).toBe("1900-02-28");
  expect(monthDays("2023-10")[6]).toBe("2023-10-01");
  expect(monthDays("2023-12").at(-1)).toBe("2023-12-31");
});

it("expands only the requested day, keeps matches distinct, and limits long days", () => {
  const { byDay } = journalIndex(items);
  const matches = journalMatches(items, { ...filters, query: "garden" });
  const day = "2024-02-29";
  const firstPage = journalPage(byDay, matches, "", day, 2);
  expect(firstPage.count).toBe(3);
  expect(firstPage.more).toBe(true);
  expect(firstPage.days[0].matching?.has(items[0])).toBe(false);
  expect(firstPage.days[0].matching?.has(items[1])).toBe(true);
  expect(firstPage.days[0].items).toEqual(items.slice(0, 3));
  const complete = journalPage(byDay, matches, "2024-02", day, 4);
  expect(complete.count).toBe(2);
  expect(complete.more).toBe(false);
  expect(complete.days[0].items).toEqual(items.slice(0, 3));
  expect(journalPage(byDay, matches, day, "", 4).days[0].items).toEqual(items.slice(1, 3));
  expect(journalPage(byDay, matches, "2023-12", day, 4).expanded).toBe(false);
  expect(journalPage(byDay, matches, "2024-01", day, 4).days).toEqual([]);
});
