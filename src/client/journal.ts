import type { Operation, RecordState, Slot, Tracker } from "../shared/model";
import { activityHistory, type HistoryItem, historicalSlots } from "./history";

export const JOURNAL_KINDS = {
  all: "All entries",
  notes: "With notes",
  confirmed: "Confirmed slots",
  skipped: "Skipped slots",
  unknown: "Unknown slots",
  extra: "Extra logs",
  conflict: "Conflicts",
} as const;

export interface JournalFilters {
  query: string;
  trackerId: string;
  kind: keyof typeof JOURNAL_KINDS;
}

export interface JournalItem extends HistoryItem {
  tracker: Tracker | null;
  name: string;
  slot?: Slot;
  slotLabel: string;
  reviewKey?: string;
}

export function buildJournal(
  records: Map<string, RecordState>,
  operations: Operation[],
  trackerId?: string,
): JournalItem[] {
  const retired = historicalSlots(operations);
  return activityHistory(records, trackerId).map((item) => {
    const owner = records.get(`tracker/${item.trackerId}`);
    const tracker = (owner?.value as Tracker | undefined) ?? null;
    const name = tracker?.name ?? (owner?.conflict ? "Conflicting tracker" : "Missing tracker");
    const current = tracker?.slots.find((slot) => slot.id === item.slotId);
    const slot =
      current ??
      (item.slotId && tracker ? retired.get(`${item.trackerId}/${item.slotId}`) : undefined);
    const slotLabel = !item.slotId
      ? "Extra occurrence"
      : !slot
        ? "Unknown slot"
        : (slot.name || "Any time") + (current ? "" : " / Retired slot");
    const reviewKey =
      item.state === "conflict"
        ? `${item.slotId ? "entry" : "event"}/${item.key}`
        : owner?.conflict
          ? `tracker/${item.trackerId}`
          : undefined;
    return { ...item, tracker, name, slot, slotLabel, reviewKey };
  });
}

export function searchTerms(query: string) {
  return [...new Set(query.split(/\s+/).filter(Boolean))].map(
    (term) => new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu"),
  );
}

function matchesKind(item: JournalItem, kind: JournalFilters["kind"]) {
  switch (kind) {
    case "all":
      return true;
    case "notes":
      return Boolean(item.note.trim());
    case "conflict":
      return Boolean(item.reviewKey);
    case "extra":
      return !item.slotId && item.state === "confirmed";
    default:
      return Boolean(item.slotId) && item.state === kind;
  }
}

export function journalMatches(history: JournalItem[], filters: JournalFilters) {
  const terms = searchTerms(filters.query);
  const highlight = terms.length
    ? new RegExp(
        terms
          .map((term) => term.source)
          .sort((a, b) => b.length - a.length)
          .join("|"),
        "giu",
      )
    : null;
  const days = new Map<string, number>();
  const months = new Set<string>();
  const items = history.filter((item) => {
    if (filters.trackerId && filters.trackerId !== item.trackerId) return false;
    if (!matchesKind(item, filters.kind)) return false;
    if (
      !terms.every(
        (term) => term.test(item.name) || term.test(item.slotLabel) || term.test(item.note),
      )
    )
      return false;
    days.set(item.day, (days.get(item.day) ?? 0) + 1);
    months.add(item.day.slice(0, 7));
    return true;
  });
  return { items, days, months: [...months], highlight };
}

export function journalIndex(history: JournalItem[]) {
  const names = new Map<string, string>();
  const byDay = new Map<string, JournalItem[]>();
  for (const item of history) {
    names.set(item.trackerId, item.name + (item.tracker?.archived ? " (archived)" : ""));
    const group = byDay.get(item.day) ?? [];
    group.push(item);
    byDay.set(item.day, group);
  }
  return { trackers: [...names].sort((a, b) => a[1].localeCompare(b[1])), byDay };
}

export function journalPage(
  byDay: Map<string, JournalItem[]>,
  matches: ReturnType<typeof journalMatches>,
  period: string,
  wholeDay: string,
  limit: number,
) {
  const visible = period
    ? matches.items.filter((item) => item.day.startsWith(period))
    : matches.items;
  const groups = new Map<string, JournalItem[]>();
  for (const item of visible.slice(0, limit)) {
    const group = groups.get(item.day) ?? [];
    group.push(item);
    groups.set(item.day, group);
  }
  const days = [...groups].map(([day, items]) => {
    const all = byDay.get(day) ?? items;
    const canExpand = all.length > (matches.days.get(day) ?? 0);
    const expanded = canExpand && day === wholeDay;
    // Keep the original matches in view even on days with many other entries
    const onPage = new Set(items);
    const rows = expanded ? all.filter((item, index) => index < limit || onPage.has(item)) : items;
    return {
      day,
      total: all.length,
      canExpand,
      matching: expanded ? new Set(visible.filter((item) => item.day === day)) : null,
      items: rows,
      more: expanded && all.length > rows.length,
    };
  });
  return {
    days,
    count: visible.length,
    expanded: days.some((group) => group.matching),
    more: visible.length > limit || days.some((group) => group.more),
  };
}

// Work with calendar dates in UTC so a local time change cannot shift a column
export function monthDays(month: string): (string | null)[] {
  const first = new Date(`${month}-01T00:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return Array.from({ length: offset + count }, (_, index) =>
    index < offset ? null : `${month}-${String(index - offset + 1).padStart(2, "0")}`,
  );
}
