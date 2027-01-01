import type {
  Entry,
  ExtraEvent,
  Operation,
  RecordState,
  Slot,
  Status,
  Tracker,
} from "../shared/model";

export interface ExtraSummary {
  count: number;
  latest: string | null;
  disputed: boolean;
}

export function extraSummaries(records: Map<string, RecordState>, day?: string) {
  const result = new Map<string, ExtraSummary>();
  for (const record of records.values()) {
    if (record.kind !== "event") continue;
    for (const head of record.heads) {
      const event = head.value as ExtraEvent;
      if (event.deleted || (day && event.day !== day)) continue;
      const key = `${event.trackerId}/${event.day}`;
      const summary = result.get(key) ?? { count: 0, latest: null, disputed: false };
      if (record.conflict) summary.disputed = true;
      else {
        summary.count++;
        if (
          event.occurredAt &&
          (!summary.latest || Date.parse(event.occurredAt) > Date.parse(summary.latest))
        )
          summary.latest = event.occurredAt;
      }
      result.set(key, summary);
      if (!record.conflict) break;
    }
  }
  return result;
}

export function extraRecords(
  records: Map<string, RecordState>,
  trackerId: string,
  day: string,
): RecordState[] {
  return [...records.values()]
    .filter((record) => {
      if (record.kind !== "event") return false;
      return record.heads.some((op) => {
        const value = op.value as ExtraEvent;
        return value.trackerId === trackerId && value.day === day && !value.deleted;
      });
    })
    .sort((a, b) => {
      const time = (record: RecordState) =>
        (record.value as ExtraEvent | null)?.occurredAt ?? record.heads[0].createdAt;
      return time(a).localeCompare(time(b)) || a.key.localeCompare(b.key);
    });
}

export interface HistoryItem {
  trackerId: string;
  key: string;
  day: string;
  slotId?: string;
  state: Status | "conflict";
  note: string;
  occurredAt: string | null;
}

export function historicalSlots(operations: Operation[]) {
  const slots = new Map<string, Slot>();
  for (const op of operations) {
    if (op.kind !== "tracker") continue;
    for (const slot of (op.value as Tracker).slots) {
      const key = `${op.key}/${slot.id}`;
      if (!slots.has(key)) slots.set(key, slot);
    }
  }
  return slots;
}

export function activityHistory(
  records: Map<string, RecordState>,
  trackerId?: string,
): HistoryItem[] {
  const items: HistoryItem[] = [];
  for (const record of records.values()) {
    if (record.kind === "entry") {
      const [owner, day, slotId] = record.key.split("/");
      if (trackerId && owner !== trackerId) continue;
      const entry = record.value as Entry | null;
      if (entry?.state === "unknown" && !entry.note) continue;
      items.push({
        trackerId: owner,
        key: record.key,
        day,
        slotId,
        state: entry?.state ?? "conflict",
        note: entry?.note ?? "",
        occurredAt: entry?.occurredAt ?? null,
      });
    } else if (record.kind === "event") {
      const seen = new Set<string>();
      const event = record.value as ExtraEvent | null;
      for (const op of record.heads) {
        const value = op.value as ExtraEvent;
        if (value.deleted || (trackerId && value.trackerId !== trackerId)) continue;
        const ownerDay = `${value.trackerId}/${value.day}`;
        if (seen.has(ownerDay)) continue;
        seen.add(ownerDay);
        items.push({
          trackerId: value.trackerId,
          key: record.key,
          day: value.day,
          state: event ? "confirmed" : "conflict",
          note: event?.note ?? "",
          occurredAt: event?.occurredAt ?? null,
        });
      }
    }
  }
  return items.sort(
    (a, b) =>
      b.day.localeCompare(a.day) ||
      compareTime(a.occurredAt, b.occurredAt) ||
      a.key.localeCompare(b.key) ||
      a.trackerId.localeCompare(b.trackerId),
  );
}

function compareTime(a: string | null, b: string | null) {
  if (a && b) return Date.parse(b) - Date.parse(a);
  return Number(Boolean(b)) - Number(Boolean(a));
}
