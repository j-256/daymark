import { BellOff, BellRing, Plus, X } from "lucide-react";
import { useState } from "react";
import { PREVIEW } from "../client/preview";
import { newReminder, type Reminder, type ReminderTracker } from "../client/reminders";
import type { Reminders } from "../client/useReminders";
import { LIMITS } from "../shared/validation";
import { ErrorMessage, Sheet } from "./ui";

const previewHint =
  "Preview saves reminders on this device. You can test a notification now, but scheduled delivery is off.";
const privacy =
  "Daymark links the schedule, time zone, and this device's push address to your account. Notification text stays on this device.";

export function NotificationSettings({ reminders: r }: { reminders: Reminders }) {
  if (!r.available) return null;
  if (PREVIEW)
    return (
      <section className="settings-section">
        <h2>Notifications</h2>
        <p>Choose the bell beside a tracker to set up a reminder.</p>
        <p className="hint">{previewHint}</p>
      </section>
    );
  return (
    <section className="settings-section">
      <h2>Notifications</h2>
      <p>
        {r.active && !r.problem && !r.error
          ? "On for this device"
          : r.active
            ? "Delivery needs attention"
            : "Off for this device"}
      </p>
      <p className="hint">
        Choose the bell beside a tracker in Trackers to set reminders. Signing out turns off
        reminders on this device. Reminders repeat while Daymark is closed. Open it online after
        changing time zones to update delivery.
      </p>
      <p className="hint">{privacy}</p>
      {!r.online && <p className="hint">Connect to change delivery.</p>}
      {r.problem && <p className="hint">{r.problem}</p>}
      {!r.problem && (!r.active || r.error) && (
        <button
          className="secondary"
          type="button"
          disabled={!r.online || r.busy}
          onClick={() => void r.change("enable")}
        >
          <BellRing />
          {r.active ? "Retry notifications" : "Enable notifications"}
        </button>
      )}
      {r.active && (
        <>
          {!r.problem && (
            <button
              className="list-action"
              type="button"
              disabled={r.busy}
              onClick={() => void r.change("test")}
            >
              <BellRing />
              Show test notification
            </button>
          )}
          <button
            className="list-action"
            type="button"
            disabled={r.busy || !r.online}
            onClick={() => void r.change("disable")}
          >
            <BellOff />
            Turn off notifications
          </button>
        </>
      )}
      <ErrorMessage text={r.error} />
    </section>
  );
}

export function ReminderSheet({
  item,
  reminders: r,
  close,
}: {
  item: ReminderTracker;
  reminders: Reminders;
  close: () => void;
}) {
  const saved = r.rules.filter((rule) => rule.trackerId === item.id);
  const [rules, setRules] = useState(() => (saved.length ? saved : [newReminder(item)]));
  const patch = (id: string, changes: Partial<Reminder>) =>
    setRules((previous) =>
      previous.map((rule) => (rule.id === id ? { ...rule, ...changes } : rule)),
    );
  const invalid = rules.some((rule) => rule.cadence === "weekdays" && !rule.weekdays.length);
  const enabling = !PREVIEW && !r.active && rules.length > 0;
  return (
    <Sheet title={`Reminders for ${item.value.name}`} close={close}>
      <p className="hint">
        {PREVIEW
          ? previewHint
          : "Reminders follow their own schedule on this device, even after you log an activity."}
      </p>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (!invalid && (await r.change(enabling ? "enable" : "save", item.id, rules))) close();
        }}
      >
        {rules.map((rule, index) => (
          <fieldset className="reminder" key={rule.id}>
            <legend>Reminder {index + 1}</legend>
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove reminder ${index + 1}`}
              onClick={() => setRules(rules.filter((other) => other !== rule))}
            >
              <X />
            </button>
            <label>
              Slot
              <select value={rule.slot} onChange={(e) => patch(rule.id, { slot: e.target.value })}>
                <option value="">Whole tracker</option>
                {item.value.slots.map((slot, i) => (
                  <option key={slot.id} value={slot.id}>
                    {[slot.name || `Slot ${i + 1}`, slot.time].filter(Boolean).join(" · ")}
                  </option>
                ))}
                {rule.slot && !item.value.slots.some((slot) => slot.id === rule.slot) && (
                  <option value={rule.slot}>Removed slot (paused)</option>
                )}
              </select>
            </label>
            <div className="reminder-time">
              <label>
                Reminder time
                <input
                  type="time"
                  value={rule.time}
                  required
                  onChange={(e) => patch(rule.id, { time: e.target.value })}
                />
              </label>
              <label>
                Repeat
                <select
                  value={rule.cadence}
                  onChange={(e) =>
                    patch(rule.id, { cadence: e.target.value as Reminder["cadence"] })
                  }
                >
                  <option value="daily">Every day</option>
                  <option value="weekdays">Selected days</option>
                  <option value="interval">Every N days</option>
                </select>
              </label>
            </div>
            {rule.cadence === "weekdays" && (
              <fieldset>
                <legend>Days of the week</legend>
                <div className="weekday-choices">
                  {[
                    "Sunday",
                    "Monday",
                    "Tuesday",
                    "Wednesday",
                    "Thursday",
                    "Friday",
                    "Saturday",
                  ].map((day, i) => (
                    <label className="weekday-choice" key={day}>
                      <input
                        type="checkbox"
                        aria-label={day}
                        checked={rule.weekdays.includes(i)}
                        onChange={(e) =>
                          patch(rule.id, {
                            weekdays: e.target.checked
                              ? [...rule.weekdays, i]
                              : rule.weekdays.filter((d) => d !== i),
                          })
                        }
                      />
                      <span>{day[0]}</span>
                    </label>
                  ))}
                </div>
                {!rule.weekdays.length && <p className="hint">Choose at least one day.</p>}
              </fieldset>
            )}
            {rule.cadence === "interval" && (
              <div className="reminder-time">
                <label>
                  Days between
                  <input
                    type="number"
                    value={rule.interval || ""}
                    required
                    min={1}
                    max={LIMITS.intervalDays}
                    onChange={(e) => patch(rule.id, { interval: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Starting on
                  <input
                    type="date"
                    value={rule.start}
                    required
                    min="1900-01-01"
                    max="2200-12-31"
                    onChange={(e) => patch(rule.id, { start: e.target.value })}
                  />
                </label>
              </div>
            )}
            <label className="check-label">
              <input
                type="checkbox"
                checked={rule.details}
                onChange={(e) => patch(rule.id, { details: e.target.checked })}
              />
              Show activity and slot on lock screen
            </label>
            {PREVIEW && !r.problem && (
              <button
                type="button"
                className="secondary"
                disabled={r.busy}
                onClick={() => void r.change("test", item.id, [rule])}
              >
                <BellRing />
                Test notification
              </button>
            )}
          </fieldset>
        ))}
        <button
          type="button"
          className="text-button"
          onClick={() => setRules([...rules, newReminder(item)])}
        >
          <Plus />
          Add reminder
        </button>
        {enabling && <p className="hint">{privacy}</p>}
        {r.problem && <p className="hint">{r.problem}</p>}
        {!PREVIEW && !r.online && <p className="hint">Connect to change reminders.</p>}
        <ErrorMessage text={r.error} />
        <button
          className="primary"
          type="submit"
          disabled={r.busy || invalid || (!PREVIEW && !r.online) || Boolean(enabling && r.problem)}
        >
          {r.busy
            ? "Saving..."
            : enabling
              ? "Enable and save reminders"
              : rules.length
                ? "Save reminders"
                : "Clear reminders"}
        </button>
      </form>
    </Sheet>
  );
}
