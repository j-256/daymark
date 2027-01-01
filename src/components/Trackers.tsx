import { ArrowDown, ArrowUp, Bell, BellRing, History, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { MoveDirection } from "../client/ordering";
import type { Daymark } from "../client/useDaymark";
import type { Reminders } from "../client/useReminders";
import type { Operation } from "../shared/model";
import { EraseTrackers } from "./EraseTrackers";
import { ReminderSheet } from "./Reminders";
import type { TrackerItem } from "./TrackerForm";
import { weekdayLabel } from "./Views";

function Description({ item }: { item: TrackerItem }) {
  const { category, name, slots, schedule, intervalDays } = item.value;
  return (
    <>
      <span className="item-name">{name}</span>
      <span className="item-meta">
        {category || "Personal"} / {slots.length} {slots.length === 1 ? "slot" : "slots"} /{" "}
        {schedule === "interval"
          ? `Every ${intervalDays} days after completion`
          : schedule === "weekdays"
            ? weekdayLabel(item.value)
            : schedule}
      </span>
    </>
  );
}

export function Trackers({
  reminders,
  items,
  archived,
  add,
  edit,
  changeArchive,
  move,
  busy,
  history,
  daymark,
  notify,
}: {
  reminders: Reminders;
  items: TrackerItem[];
  archived: boolean;
  add: () => void;
  edit: (item: TrackerItem) => void;
  changeArchive: (items: TrackerItem[], archive: boolean) => Promise<boolean>;
  move: (id: string, direction: MoveDirection) => Promise<void>;
  busy: boolean;
  history: (id: string) => void;
  daymark: Daymark;
  notify: (text: string) => void;
}) {
  const [reminderId, setReminderId] = useState<string>();
  const target = items.find((item) => item.id === reminderId);
  const [reordering, setReordering] = useState(false);
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [review, setReview] = useState<{ items: TrackerItem[]; snapshot: Operation[] } | null>(
    null,
  );
  useEffect(() => {
    if (review?.items.some((item) => !items.some((current) => current.id === item.id)))
      setReview(null);
  }, [items, review]);
  const categories = [...new Set(items.map((item) => item.value.category))];
  const shown =
    category === null ? items : items.filter((item) => item.value.category === category);
  const selected = shown.filter((item) => selection?.has(item.id));
  const all = shown.length > 0 && selected.length === shown.length;
  const action = archived ? "Restore" : "Archive";
  const reset = () => {
    setSelection(null);
    setCategory(null);
    setReview(null);
  };
  const archive = async (group: TrackerItem[]) => {
    if (await changeArchive(group, !archived)) reset();
  };
  const confirmDelete = (group: TrackerItem[]) =>
    setReview({ items: group, snapshot: daymark.operations });
  return (
    <>
      <div className="page-title tracker-heading">
        <h1>{archived ? "Archived" : "Trackers"}</h1>
        {selection ? (
          <button type="button" className="text-button" disabled={busy} onClick={reset}>
            Cancel
          </button>
        ) : (
          <div className="tracker-actions">
            {!reordering && !!items.length && (
              <button
                type="button"
                className="text-button"
                aria-label="Select trackers"
                disabled={busy}
                onClick={() => setSelection(new Set())}
              >
                Select
              </button>
            )}
            {(items.length > 1 || reordering) && (
              <button
                type="button"
                className="text-button"
                disabled={busy}
                aria-pressed={reordering}
                aria-label={reordering ? "Done reordering" : "Reorder trackers"}
                onClick={() => setReordering((value) => !value)}
              >
                {reordering ? "Done" : "Reorder"}
              </button>
            )}
            {!reordering && (
              <button type="button" className="text-button" aria-label="Add tracker" onClick={add}>
                <Plus />
                Add
              </button>
            )}
          </div>
        )}
      </div>
      {selection && (
        <div className="tracker-selection">
          {(categories.length > 1 || category !== null) && (
            <select
              aria-label="Select by category"
              value={category === null ? "" : `category:${category}`}
              onChange={(event) => {
                const value = event.target.value;
                setCategory(value === "" ? null : value.slice("category:".length));
                setSelection(new Set());
              }}
              disabled={busy}
            >
              <option value="">All categories</option>
              {categories.map((name) => (
                <option key={name} value={`category:${name}`}>
                  {name || "Personal"}
                </option>
              ))}
            </select>
          )}
          <div className="tracker-actions">
            <button
              type="button"
              className="text-button"
              disabled={busy || !shown.length}
              onClick={() => setSelection(new Set(all ? [] : shown.map((item) => item.id)))}
            >
              {all ? "Deselect all" : "Select all"}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy || !selected.length}
              onClick={() => void archive(selected)}
            >
              {action} {selected.length || "selected"}
            </button>
            <button
              type="button"
              className="secondary delete-button"
              disabled={busy || !selected.length}
              onClick={() => confirmDelete(selected)}
            >
              Delete{selected.length ? ` ${selected.length}` : ""}
            </button>
          </div>
        </div>
      )}
      {!shown.length && (
        <p className="empty">
          {category !== null
            ? "No trackers in this category."
            : archived
              ? "No archived trackers."
              : "No active trackers."}
        </p>
      )}
      <ol className="tracker-list" aria-busy={busy}>
        {shown.map((item, index) => {
          const {
            id,
            value: { name },
          } = item;
          return (
            <li className="tracker-row" key={id}>
              {selection ? (
                <label className="check-label">
                  <input
                    type="checkbox"
                    disabled={busy}
                    aria-label={`Select ${name}`}
                    checked={selection.has(id)}
                    onChange={(event) => {
                      const next = new Set(selection);
                      if (event.target.checked) next.add(id);
                      else next.delete(id);
                      setSelection(next);
                    }}
                  />
                  <span className="item-copy">
                    <Description item={item} />
                  </span>
                </label>
              ) : (
                <>
                  <button
                    type="button"
                    className="item-copy"
                    aria-label={`Edit ${name}`}
                    onClick={() => edit(item)}
                  >
                    <Description item={item} />
                  </button>
                  {reordering ? (
                    <>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Move ${name} up`}
                        disabled={busy || index === 0}
                        onClick={() => void move(id, "up")}
                      >
                        <ArrowUp />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Move ${name} down`}
                        disabled={busy || index === shown.length - 1}
                        onClick={() => void move(id, "down")}
                      >
                        <ArrowDown />
                      </button>
                    </>
                  ) : (
                    <>
                      {!archived && reminders.available && (
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`Reminders for ${name}`}
                          disabled={busy}
                          onClick={() => setReminderId(id)}
                        >
                          {reminders.rules.some((rule) => rule.trackerId === id) ? (
                            <BellRing />
                          ) : (
                            <Bell />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Recent history for ${name}`}
                        onClick={() => history(id)}
                      >
                        <History />
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        disabled={busy}
                        aria-label={`${action} ${name}`}
                        onClick={() => void archive([item])}
                      >
                        {action}
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        disabled={busy}
                        aria-label={`Delete ${name}`}
                        onClick={() => confirmDelete([item])}
                      >
                        <Trash2 />
                      </button>
                    </>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>
      {target && reminders.available && (
        <ReminderSheet item={target} reminders={reminders} close={() => setReminderId(undefined)} />
      )}
      {review && (
        <EraseTrackers
          daymark={daymark}
          {...review}
          cancel={() => setReview(null)}
          done={() => {
            reset();
            notify(
              review.items.length === 1
                ? "Tracker deleted"
                : `${review.items.length} trackers deleted`,
            );
          }}
        />
      )}
    </>
  );
}
