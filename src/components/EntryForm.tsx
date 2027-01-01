import { useMemo, useState } from "react";
import { message } from "../client/api";
import {
  activityTime,
  clockDay,
  localInstants,
  savedInstant,
  type TimeChoice,
} from "../client/entry-time";
import { consumptionFor, formatQuantity } from "../client/inventory";
import type { Daymark } from "../client/useDaymark";
import {
  type Entry,
  type ExtraEvent,
  entryKey,
  localDay,
  materialize,
  type Slot,
  type Status,
  type Tracker,
} from "../shared/model";
import { ErrorMessage, Sheet } from "./ui";

export interface EntrySelection {
  trackerId: string;
  tracker: Tracker;
  slot: Slot;
  day: string;
  value: Entry;
  parents: string[];
  extra?: boolean;
  eventKey?: string;
  manageExtras?: boolean;
}
export function EntryForm({
  selection,
  daymark,
  close,
  notify,
}: {
  selection: EntrySelection;
  daymark: Daymark;
  close: () => void;
  notify: (text: string) => void;
}) {
  const [state, setState] = useState<Status>(selection.value.state);
  const [day, setDay] = useState(selection.day);
  const extraOnly = Boolean(selection.extra || selection.manageExtras || selection.eventKey);
  const [addExtra, setAddExtra] = useState(false);
  const extra = extraOnly || addExtra;
  const creatingExtra = extra && !selection.eventKey;
  const [time, setTime] = useState(
    selection.value.occurredAt
      ? new Date(selection.value.occurredAt).toTimeString().slice(0, 5)
      : "",
  );
  const [timeChanged, setTimeChanged] = useState(false);
  const [timeChoice, setTimeChoice] = useState<TimeChoice>("earlier");
  const original = creatingExtra ? null : selection.value.occurredAt;
  const timeDay = clockDay(original, day);
  let ambiguous = false;
  try {
    ambiguous = (timeChanged || creatingExtra) && localInstants(timeDay, time).length > 1;
  } catch {}
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(selection.value.note);
  const records = useMemo(() => materialize(daymark.operations), [daymark.operations]);
  const inventory = consumptionFor(
    selection.tracker,
    creatingExtra ? undefined : selection.value,
    extra || state === "confirmed",
  );
  const supply = inventory
    ? records.get(`inventory/${inventory.itemId}`)?.heads[0].value
    : undefined;
  const stockUnit = supply && "unit" in supply ? supply.unit : "units";
  const occurrences = [...records.values()].filter((record) => {
    const value = record.value as ExtraEvent | null;
    return (
      record.kind === "event" &&
      value &&
      !value.deleted &&
      value.trackerId === selection.trackerId &&
      value.day === day
    );
  });
  return (
    <Sheet
      title={
        selection.manageExtras
          ? "Manage extra logs"
          : extraOnly
            ? `Extra occurrence / ${selection.tracker.name}`
            : selection.tracker.name
      }
      close={close}
    >
      {selection.manageExtras && (
        <>
          <p className="hint">
            {selection.tracker.name} / {selection.day}
          </p>
          <ErrorMessage text={error} />
        </>
      )}
      {!selection.manageExtras && (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            setError("");
            setBusy(true);
            try {
              const occurredAt = savedInstant(
                original,
                timeChanged || creatingExtra,
                day,
                time,
                timeChoice,
              );
              if (extra) {
                const value: ExtraEvent = {
                  trackerId: selection.trackerId,
                  day,
                  occurredAt,
                  note,
                  deleted: false,
                  ...(inventory ? { inventory } : {}),
                };
                await daymark.save(
                  "event",
                  selection.eventKey ?? crypto.randomUUID(),
                  value,
                  selection.eventKey ? selection.parents : [],
                );
              } else {
                const key = entryKey(selection.trackerId, day, selection.slot.id);
                await daymark.save(
                  "entry",
                  key,
                  {
                    state,
                    note,
                    occurredAt: state === "confirmed" ? occurredAt : null,
                    ...(inventory ? { inventory } : {}),
                  },
                  selection.parents,
                );
              }
              notify(creatingExtra ? "Extra occurrence logged" : "Entry saved");
              close();
            } catch (e) {
              setError(message(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {!extraOnly && (
            <p className="muted">
              {selection.slot.name || "Daily record"}
              {selection.slot.time ? ` / ${selection.slot.time}` : ""}
            </p>
          )}
          <label>
            Date
            <input
              type="date"
              readOnly={!creatingExtra}
              value={day}
              max={localDay()}
              min="1900-01-01"
              onChange={(event) => setDay(event.target.value)}
              required
            />
          </label>
          {!extra && (
            <label>
              Status
              <select value={state} onChange={(event) => setState(event.target.value as Status)}>
                <option value="unknown">Unknown</option>
                <option value="confirmed">Confirmed</option>
                <option value="skipped">Skipped</option>
              </select>
            </label>
          )}
          <label>
            Time (optional)
            <input
              type="time"
              value={time}
              onChange={(event) => {
                setTime(event.target.value);
                setTimeChanged(true);
              }}
            />
          </label>
          {timeDay !== day && (
            <p className="hint">
              This time is on {timeDay} in {Intl.DateTimeFormat().resolvedOptions().timeZone}. The
              activity stays on {day}.
            </p>
          )}
          {ambiguous && (
            <label>
              Repeated local time
              <select
                value={timeChoice}
                onChange={(event) => setTimeChoice(event.target.value as TimeChoice)}
              >
                <option value="earlier">First occurrence</option>
                <option value="later">Second occurrence</option>
              </select>
            </label>
          )}
          <label>
            Notes
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              maxLength={2000}
            />
          </label>
          {!extraOnly && (
            <label className="check-label">
              <input
                type="checkbox"
                checked={extra}
                onChange={(event) => {
                  setAddExtra(event.target.checked);
                  if (!event.target.checked) setDay(selection.day);
                }}
              />
              Log an extra occurrence
            </label>
          )}
          <p className="hint">Extra occurrences are separate from the scheduled slot.</p>
          {inventory && (
            <p className="hint">
              Stock use: {formatQuantity(inventory.quantity)} {stockUnit}.
            </p>
          )}
          <ErrorMessage text={error} />
          <button className="primary" type="submit" disabled={busy}>
            {busy ? "Saving..." : creatingExtra ? "Log occurrence" : "Save entry"}
          </button>
        </form>
      )}
      {!selection.eventKey && (selection.manageExtras || occurrences.length > 0) && (
        <section className="settings-section" aria-label="Extra occurrences">
          <h3>Extra occurrences</h3>
          {!occurrences.length && <p className="hint">No extra logs for this date.</p>}
          {occurrences.map((record) => {
            const value = record.value as ExtraEvent;
            return (
              <div key={record.key} className="occurrence">
                <p>
                  {value.occurredAt ? activityTime(value.occurredAt, day) : "Time not recorded"}
                </p>
                {value.note && <p>{value.note}</p>}
                <button
                  type="button"
                  className="text-button"
                  aria-label="Delete extra occurrence"
                  disabled={busy || record.conflict}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await daymark.save(
                        "event",
                        record.key,
                        { ...value, deleted: true },
                        record.heads.map((op) => op.id),
                      );
                      notify("Extra occurrence deleted");
                    } catch (e) {
                      setError(message(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Delete
                </button>
              </div>
            );
          })}
        </section>
      )}
    </Sheet>
  );
}
