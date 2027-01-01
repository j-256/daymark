import { useState } from "react";
import { activityTime } from "../client/entry-time";
import { buildJournal } from "../client/journal";
import { localDay, type Operation, type RecordState, type Tracker } from "../shared/model";
import type { EntrySelection } from "./EntryForm";
import { HistoryAction } from "./Journal";
import { Sheet, StatusIcon } from "./ui";
import { selectionFor, statusFor, type TrackerRow } from "./Views";

const PAGE_SIZE = 20;

export function RecentHistory({
  trackerId,
  tracker,
  records,
  operations,
  close,
  selected,
  edit,
  review,
}: {
  trackerId: string;
  tracker: Tracker;
  records: Map<string, RecordState>;
  operations: Operation[];
  close: () => void;
  selected?: { row: TrackerRow; day: string };
  edit: (selection: EntrySelection) => void;
  review: (key: string) => void;
}) {
  const [count, setCount] = useState(PAGE_SIZE);
  const items = buildJournal(records, operations, trackerId);
  const target = selected && selectionFor(records, selected.row, selected.day);
  const conflicted = selected && statusFor(records, selected.row, selected.day) === "conflict";
  return (
    <Sheet title={`Recent history / ${tracker.name}`} close={close}>
      {target && (
        <button
          className="text-button"
          type="button"
          onClick={() =>
            conflicted ? review(`entry/${trackerId}/${target.day}/${target.slot.id}`) : edit(target)
          }
        >
          {conflicted ? "Review" : "Edit"} {target.day === localDay() ? "today" : target.day}
          {target.slot.name || target.slot.time ? ` / ${target.slot.name || target.slot.time}` : ""}
        </button>
      )}
      {!items.length && <p className="hint">No recorded history yet.</p>}
      {items.slice(0, count).map((item) => (
        <article className="history-entry" key={`${item.day}/${item.key}`}>
          <div className="history-copy">
            <h3>
              <time dateTime={item.day}>{item.day}</time> / {item.slotLabel}
            </h3>
            <p className="history-state">
              <StatusIcon state={item.state} />
              {item.state === "conflict"
                ? "Conflicting edits"
                : item.state[0].toUpperCase() + item.state.slice(1)}
              {item.occurredAt && (
                <time dateTime={item.occurredAt}>{activityTime(item.occurredAt, item.day)}</time>
              )}
            </p>
            {item.note && <p className="history-note">{item.note}</p>}
          </div>
          <HistoryAction item={item} records={records} edit={edit} review={review} />
        </article>
      ))}
      {items.length > count && (
        <button className="text-button" type="button" onClick={() => setCount(count + PAGE_SIZE)}>
          Show older entries
        </button>
      )}
    </Sheet>
  );
}
