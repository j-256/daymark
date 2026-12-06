import type { Entry, ExtraEvent, RecordState, Status } from "../shared/model";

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
  key: string;
  day: string;
  slotId?: string;
  state: Status | "conflict";
  note: string;
  occurredAt: string | null;
}

export function trackerHistory(
  records: Map<string, RecordState>,
  trackerId: string,
): HistoryItem[] {
  const items: HistoryItem[] = [];
  for (const record of records.values()) {
    if (record.kind === "entry") {
      const [owner, day, slotId] = record.key.split("/");
      if (owner !== trackerId) continue;
      const entry = record.value as Entry | null;
      if (entry?.state === "unknown" && !entry.note) continue;
      items.push({
        key: record.key,
        day,
        slotId,
        state: entry?.state ?? "conflict",
        note: entry?.note ?? "",
        occurredAt: entry?.occurredAt ?? null,
      });
    } else if (record.kind === "event") {
      const versions = record.heads.map((op) => op.value as ExtraEvent);
      const days = new Set(
        versions.filter((v) => v.trackerId === trackerId && !v.deleted).map((v) => v.day),
      );
      const event = record.value as ExtraEvent | null;
      for (const day of days) {
        items.push({
          key: record.key,
          day,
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
      (b.occurredAt ?? "").localeCompare(a.occurredAt ?? "") ||
      a.key.localeCompare(b.key),
  );
}
