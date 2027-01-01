import { localDay, type Tracker } from "../shared/model";
import { type DeliveryRule, MAX_RULES, REMINDER_CACHE } from "../shared/push";
import { api } from "./api";

export const ENABLED = "daymark-push-enabled";
export const SENT = "daymark-push-sent";

export async function disconnectReminders(signingOut?: string) {
  if (!("caches" in window && "locks" in navigator)) return;
  await navigator.locks.request(REMINDER_CACHE, async () => {
    const owner = localStorage.getItem(ENABLED);
    localStorage.removeItem(ENABLED);
    localStorage.removeItem(SENT);
    await caches.delete(REMINDER_CACHE).catch(() => false);
    if (!owner) return;
    const registration = await navigator.serviceWorker.getRegistration("/");
    if (!registration) return;
    for (const notification of (await registration.getNotifications?.().catch(() => [])) ?? [])
      if (notification.tag.startsWith("daymark-")) notification.close();
    const sub = await registration.pushManager.getSubscription();
    if (!sub) return;
    try {
      if (signingOut && owner === signingOut)
        await api("/api/push", { endpoint: sub.endpoint, rules: [] }, signingOut);
    } finally {
      // An expired session can no longer cancel through the authenticated API
      await sub.unsubscribe();
    }
  });
}

export interface Reminder {
  id: string;
  trackerId: string;
  slot: string;
  time: string;
  cadence: "daily" | "weekdays" | "interval";
  weekdays: number[];
  interval: number;
  start: string;
  details: boolean;
}

export interface ReminderTracker {
  id: string;
  value: Tracker;
}

export function newReminder(item: ReminderTracker): Reminder {
  const first = item.value.slots[0];
  const weekdays = item.value.schedule === "weekdays" ? item.value.weekdays : [];
  return {
    id: crypto.randomUUID(),
    trackerId: item.id,
    slot: first.id,
    time: first.time || "09:00",
    cadence: weekdays.length ? "weekdays" : "daily",
    weekdays,
    interval: 2,
    start: localDay(),
    details: false,
  };
}

function deliveryRule(reminder: Reminder): DeliveryRule {
  const { time, cadence, interval, start, weekdays } = reminder;
  if (cadence === "weekdays") return { time, cadence, weekdays: [...weekdays].sort() };
  if (cadence === "interval") return { time, cadence, interval, start };
  return { time, cadence };
}

export function planReminders(reminders: Reminder[], trackers: ReminderTracker[]) {
  const byId = new Map(trackers.map(({ id, value }) => [id, value]));
  const schedules = new Map<string, DeliveryRule>();
  const notices = [];
  for (const reminder of reminders) {
    const tracker = byId.get(reminder.trackerId);
    if (!tracker || tracker.archived) continue;
    const slot = tracker.slots.find((slot) => slot.id === reminder.slot);
    if (reminder.slot && !slot) continue;
    const rule = deliveryRule(reminder);
    schedules.set(JSON.stringify(rule), rule);
    if (schedules.size > MAX_RULES)
      throw new Error("Too many different schedules. Remove a reminder to continue.");
    notices.push({
      id: reminder.id,
      rule,
      ...(reminder.details
        ? { title: tracker.name, body: [slot?.name, slot?.time].filter(Boolean).join(" · ") }
        : {}),
    });
  }
  return { notices, rules: [...schedules.values()] };
}
