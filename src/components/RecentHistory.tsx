import { useState } from "react";
import { trackerHistory } from "../client/history";
import type { Operation, RecordState, Tracker } from "../shared/model";
import { Sheet, StatusIcon } from "./ui";

const PAGE_SIZE = 20;

export function RecentHistory({
  trackerId,
  tracker,
  records,
  operations,
  close,
  edit,
  review,
}: {
  trackerId: string;
  tracker: Tracker;
  records: Map<string, RecordState>;
  operations: Operation[];
  close: () => void;
  edit?: () => void;
  review: () => void;
}) {
  const [count, setCount] = useState(PAGE_SIZE);
  const items = trackerHistory(records, trackerId);
  const slots = new Map(tracker.slots.map((slot) => [slot.id, slot.name || "Any time"]));
  for (const op of operations) {
    if (op.kind !== "tracker" || op.key !== trackerId) continue;
    for (const slot of (op.value as Tracker).slots) {
      if (!slots.has(slot.id)) slots.set(slot.id, `${slot.name || "Any time"} / Retired slot`);
    }
  }
  return (
    <Sheet title={`Recent history / ${tracker.name}`} close={close}>
      {edit && (
        <button className="text-button" type="button" onClick={edit}>
          Edit selected entry
        </button>
      )}
      {!items.length && <p className="hint">No recorded history yet.</p>}
      {items.slice(0, count).map((item) => (
        <article className="history-entry" key={`${item.day}/${item.key}`}>
          <div className="history-copy">
            <h3>
              <time dateTime={item.day}>{item.day}</time> /{" "}
              {item.slotId ? slots.get(item.slotId) || "Retired slot" : "Extra occurrence"}
            </h3>
            <p className="history-state">
              <StatusIcon state={item.state} />
              {item.state === "conflict"
                ? "Conflicting edits"
                : item.state[0].toUpperCase() + item.state.slice(1)}
              {item.occurredAt && (
                <time dateTime={item.occurredAt}>
                  {new Date(item.occurredAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              )}
            </p>
            {item.note && <p className="history-note">{item.note}</p>}
          </div>
          {item.state === "conflict" && (
            <button className="text-button" type="button" onClick={review}>
              Review
            </button>
          )}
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
