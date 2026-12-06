import {
  Archive,
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  History,
  MoreHorizontal,
  Plus,
  RotateCcw,
  StickyNote,
} from "lucide-react";
import { useState } from "react";
import type { MoveDirection } from "../client/ordering";
import {
  completionsByTracker,
  dayDistance,
  due,
  type Entry,
  type ExtraEvent,
  entryKey,
  intervalDueDay,
  localDay,
  type RecordState,
  type Slot,
  type Status,
  shiftDay,
  type Tracker,
  weekStart,
} from "../shared/model";
import type { EntrySelection } from "./EntryForm";
import type { TrackerItem } from "./TrackerForm";
import { StatusButton, StatusIcon } from "./ui";

export interface TrackerRow {
  trackerId: string;
  tracker: Tracker;
  slot: Slot;
  retired?: boolean;
}
export type Records = Map<string, RecordState>;
export const entryRecord = (records: Records, row: TrackerRow, day: string) =>
  records.get(`entry/${entryKey(row.trackerId, day, row.slot.id)}`);
export const statusFor = (records: Records, row: TrackerRow, day: string): Status | "conflict" => {
  const record = entryRecord(records, row, day);
  return record?.conflict ? "conflict" : ((record?.value as Entry | undefined)?.state ?? "unknown");
};
export function selectionFor(records: Records, row: TrackerRow, day: string): EntrySelection {
  const record = entryRecord(records, row, day);
  return {
    trackerId: row.trackerId,
    tracker: row.tracker,
    slot: row.slot,
    day,
    value: (record?.value as Entry) ?? { state: "unknown", note: "", occurredAt: null },
    parents: record?.heads.map((op) => op.id) ?? [],
  };
}
function ago(day: string | null): string {
  if (!day) return "No confirmed history";
  const distance = dayDistance(day, localDay());
  return distance === 0 ? "Today" : distance === 1 ? "Yesterday" : `${distance} days ago`;
}

function intervalLabel(next: string | null, today: string): string {
  if (!next) return "Review history for due date";
  if (next === today) return "Due today";
  return next < today ? `Due since ${next}` : `Next due ${next}`;
}

function todayRecordDay(records: Records, row: TrackerRow, today: string): string {
  if (row.tracker.schedule !== "weekly") return today;
  const first = weekStart(today);
  const days = [...records.values()]
    .filter(
      (record) =>
        record.kind === "entry" &&
        record.key.startsWith(`${row.trackerId}/`) &&
        record.key.endsWith(`/${row.slot.id}`),
    )
    .filter((record) => {
      const day = record.key.split("/")[1];
      return (
        day >= first &&
        day <= today &&
        (record.conflict || (record.value as Entry | null)?.state === "confirmed")
      );
    })
    .sort((a, b) => Number(b.conflict) - Number(a.conflict) || b.key.localeCompare(a.key));
  return days[0]?.key.split("/")[1] ?? today;
}

interface Common {
  rows: TrackerRow[];
  records: Records;
  busy: string;
  mark: (row: TrackerRow, day: string, cycle: boolean) => Promise<void>;
  edit: (selection: EntrySelection) => void;
  review: () => void;
}
export function Today({
  rows,
  records,
  busy,
  mark,
  edit,
  review,
  add,
  history,
  recordYesterday,
}: Common & {
  add: () => void;
  recordYesterday: () => void;
  history: (row: TrackerRow, day: string) => void;
}) {
  const today = localDay();
  const pinned = rows.filter((row) => row.tracker.pinned && !row.retired);
  const completions = completionsByTracker(records, today);
  const beforeToday = pinned.some((row) => row.tracker.schedule === "interval")
    ? completionsByTracker(records, shiftDay(today, -1))
    : undefined;
  const scheduled = pinned.filter((row) =>
    due(row.tracker, today, beforeToday?.get(row.trackerId)),
  );
  const confirmed = scheduled.filter(
    (row) => statusFor(records, row, todayRecordDay(records, row, today)) === "confirmed",
  ).length;
  let category: string | null = null;
  return (
    <>
      <div className="page-title">
        <h1>Today</h1>
        <span className="date">
          {new Date(`${today}T12:00:00`).toLocaleDateString(undefined, {
            weekday: "short",
            month: "short",
            day: "numeric",
          })}
        </span>
      </div>
      <div className="summary">
        <strong>
          {confirmed}/{scheduled.length}
        </strong>
        <span>scheduled slots confirmed</span>
      </div>
      {!pinned.length && (
        <div className="empty">
          <h2>Start with one tracker</h2>
          <p>Pills, showers, chores. Log what matters to you.</p>
          <button type="button" className="primary" onClick={add}>
            <Plus />
            Add tracker
          </button>
        </div>
      )}
      <div className="quick-list">
        {pinned.map((row) => {
          const heading = category !== row.tracker.category;
          category = row.tracker.category;
          const recordDay = todayRecordDay(records, row, today);
          const state = statusFor(records, row, recordDay);
          const value = entryRecord(records, row, recordDay)?.value as Entry | null;
          const completion = completions.get(row.trackerId);
          const next =
            row.tracker.schedule === "interval"
              ? intervalDueDay(row.tracker, completion, today)
              : null;
          const label =
            row.slot.name || row.slot.time
              ? [row.slot.name, row.slot.time].filter(Boolean).join(" / ")
              : ago(completion?.last ?? null);
          return (
            <div key={`${row.trackerId}/${row.slot.id}`}>
              {heading && <h2 className="section-label">{category || "Personal"}</h2>}
              <div className="log-row">
                <button type="button" className="item-copy" onClick={() => history(row, recordDay)}>
                  <span className="item-name">{row.tracker.name}</span>
                  <span className="item-meta">
                    {row.tracker.schedule === "weekly"
                      ? [row.slot.name, row.slot.time, "This week", ago(completion?.last ?? null)]
                          .filter(Boolean)
                          .join(" / ")
                      : label}
                    {row.tracker.schedule === "interval" && ` / ${intervalLabel(next, today)}`}
                    {state === "confirmed" && value?.occurredAt
                      ? ` / ${new Date(value.occurredAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                      : ""}
                  </span>
                </button>
                <StatusButton
                  state={state}
                  label={`${row.tracker.name}${row.slot.name ? ` / ${row.slot.name}` : ""}${row.tracker.schedule === "weekly" ? " / this week" : ""}`}
                  day={recordDay}
                  disabled={busy === entryKey(row.trackerId, recordDay, row.slot.id)}
                  onClick={() => {
                    if (state === "conflict") review();
                    else void mark(row, recordDay, false);
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
      {pinned.length > 0 && (
        <button
          className="text-button extra-action"
          type="button"
          onClick={() => edit({ ...selectionFor(records, pinned[0], today), extra: true })}
        >
          <Plus />
          Log another occurrence
        </button>
      )}
      {rows.length > 0 && (
        <div>
          <button className="text-button extra-action" type="button" onClick={recordYesterday}>
            <History />
            Record for yesterday
          </button>
        </div>
      )}
      <p className="hint">Unknown is unrecorded. Skipped is an explicit choice.</p>
    </>
  );
}

export function Weeks({
  rows,
  records,
  busy,
  mark,
  edit,
  review,
  details,
}: Common & { details: (row: TrackerRow, day: string) => void }) {
  const today = localDay();
  const [start, setStart] = useState(weekStart(today));
  const [count, setCount] = useState(1);
  const [selected, setSelected] = useState(today);
  const extrasByDay = new Map<string, number>();
  for (const record of records.values()) {
    if (record.kind !== "event" || !record.value) continue;
    const value = record.value as ExtraEvent;
    if (!value.deleted) {
      const key = `${value.trackerId}/${value.day}`;
      extrasByDay.set(key, (extrasByDay.get(key) ?? 0) + 1);
    }
  }
  const firstSlot = new Map<string, string>();
  for (const row of rows)
    if (!firstSlot.has(row.trackerId)) firstSlot.set(row.trackerId, row.slot.id);

  const range = (day: string) => {
    const options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
    return `${new Date(`${day}T12:00:00`).toLocaleDateString(undefined, options)} - ${new Date(`${shiftDay(day, 6)}T12:00:00`).toLocaleDateString(undefined, options)}`;
  };
  return (
    <>
      <div className="page-title">
        <h1>Weeks</h1>
      </div>
      <div className="week-controls">
        <button
          type="button"
          className="icon-button"
          aria-label="Previous week"
          onClick={() => setStart(shiftDay(start, -7))}
        >
          <ChevronLeft />
        </button>
        <label className="week-date">
          <span>{range(start)}</span>
          <input
            type="date"
            aria-label="Jump to week"
            value={start}
            max={today}
            min="1900-01-01"
            onChange={(event) => {
              if (event.target.value) setStart(weekStart(event.target.value));
            }}
          />
        </label>
        <button
          type="button"
          className="icon-button"
          aria-label="Next week"
          disabled={start >= weekStart(today)}
          onClick={() => setStart(shiftDay(start, 7))}
        >
          <ChevronRight />
        </button>
        <select
          aria-label="Weeks shown"
          value={count}
          onChange={(event) => setCount(Number(event.target.value))}
        >
          <option value={1}>1 week</option>
          <option value={3}>3 weeks</option>
        </select>
      </div>
      <div className="legend">
        <span>
          <StatusIcon state="unknown" />
          Unknown
        </span>
        <span className="good">
          <StatusIcon state="confirmed" />
          Confirmed
        </span>
        <span>
          <StatusIcon state="skipped" />
          Skipped
        </span>
        <span>
          <StickyNote />
          Note
        </span>
        <span>+n Extra logs</span>
      </div>
      {!rows.length && <p className="empty">Add a tracker to start your history.</p>}
      {Array.from({ length: count }, (_, week) => {
        const first = shiftDay(start, -7 * week);
        const days = Array.from({ length: 7 }, (_, index) => shiftDay(first, index));
        const focus = days.includes(selected) ? selected : first;
        return (
          <section className="week-block" key={first}>
            {count > 1 && <h2>{range(first)}</h2>}
            <div className="day-heads">
              {days.map((day, index) => (
                <button
                  type="button"
                  className={`day-head${day === today ? " current" : ""}${day === selected ? " selected" : ""}`}
                  key={day}
                  disabled={day > today}
                  aria-label={`Select ${day} for details`}
                  aria-pressed={day === selected}
                  onClick={() => setSelected(day)}
                >
                  <span>{["M", "T", "W", "T", "F", "S", "S"][index]}</span>
                  <b>{new Date(`${day}T12:00:00`).getDate()}</b>
                </button>
              ))}
            </div>
            {rows.map((row) => (
              <div className="week-row" key={`${row.trackerId}/${row.slot.id}`}>
                <div className="week-label">
                  <button
                    type="button"
                    className="row-name"
                    onClick={() =>
                      statusFor(records, row, focus) === "conflict"
                        ? review()
                        : edit(selectionFor(records, row, focus))
                    }
                  >
                    {row.tracker.name}
                    {row.slot.name ? ` / ${row.slot.name}` : ""}
                  </button>
                  <span>
                    {row.retired ? "Retired slot" : row.slot.time || row.tracker.category}
                  </span>
                  <button
                    className="text-button history-details-button"
                    type="button"
                    aria-label={`Details for ${row.tracker.name}${row.slot.name ? ` / ${row.slot.name}` : ""}`}
                    onClick={() => details(row, focus)}
                  >
                    Details
                  </button>
                </div>
                <div className="week-cells">
                  {days.map((day) => {
                    const state = statusFor(records, row, day);
                    return (
                      <StatusButton
                        key={day}
                        weekly
                        note={Boolean(
                          (entryRecord(records, row, day)?.value as Entry | null)?.note,
                        )}
                        extraCount={
                          firstSlot.get(row.trackerId) === row.slot.id
                            ? (extrasByDay.get(`${row.trackerId}/${day}`) ?? 0)
                            : 0
                        }
                        state={state}
                        label={row.tracker.name}
                        day={day}
                        disabled={day > today || busy === entryKey(row.trackerId, day, row.slot.id)}
                        onClick={() => {
                          if (state === "conflict") review();
                          else void mark(row, day, true);
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </section>
        );
      })}
      <p className="hint">Tap a mark to change its status. Select a date for Details.</p>
    </>
  );
}

export function Trackers({
  items,
  archived,
  add,
  edit,
  update,
  move,
  moving,
  history,
}: {
  items: TrackerItem[];
  archived: boolean;
  add: () => void;
  edit: (item: TrackerItem) => void;
  update: (item: TrackerItem, patch: Partial<Tracker>) => Promise<void>;
  move: (id: string, direction: MoveDirection) => Promise<void>;
  moving: boolean;
  history: (id: string) => void;
}) {
  const [reordering, setReordering] = useState(false);
  return (
    <>
      <div className="page-title">
        <h1>{archived ? "Archived" : "Trackers"}</h1>
        {(items.length > 1 || reordering) && (
          <button
            className="text-button reorder-toggle"
            type="button"
            aria-label={reordering ? "Done reordering" : "Reorder trackers"}
            aria-pressed={reordering}
            disabled={moving}
            onClick={() => setReordering((value) => !value)}
          >
            {reordering ? "Done" : "Reorder"}
          </button>
        )}
        <button type="button" className="text-button" onClick={add}>
          <Plus />
          Add tracker
        </button>
      </div>
      {!items.length && (
        <p className="empty">
          {archived
            ? "No archived trackers."
            : "Add your first tracker. You can change its schedule and time slots later."}
        </p>
      )}
      <ol className="tracker-list" aria-busy={moving}>
        {items.map((item, index) => (
          <li className="tracker-row" key={item.id}>
            <button type="button" className="item-copy" onClick={() => edit(item)}>
              <span className="item-name">{item.value.name}</span>
              <span className="item-meta">
                {item.value.category} / {item.value.slots.length} slot
                {item.value.slots.length === 1 ? "" : "s"} /{" "}
                {item.value.schedule === "interval"
                  ? `Every ${item.value.intervalDays} days after completion`
                  : item.value.schedule}
              </span>
            </button>
            {reordering ? (
              <>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Move ${item.value.name} up`}
                  disabled={moving || index === 0}
                  onClick={() => void move(item.id, "up")}
                >
                  <ArrowUp />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Move ${item.value.name} down`}
                  disabled={moving || index === items.length - 1}
                  onClick={() => void move(item.id, "down")}
                >
                  <ArrowDown />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Recent history for ${item.value.name}`}
                  onClick={() => history(item.id)}
                >
                  <History />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`${archived ? "Restore" : "Archive"} ${item.value.name}`}
                  onClick={() => void update(item, { archived: !archived })}
                >
                  {archived ? <RotateCcw /> : <Archive />}
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Edit ${item.value.name}`}
                  onClick={() => edit(item)}
                >
                  <MoreHorizontal />
                </button>
              </>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}
