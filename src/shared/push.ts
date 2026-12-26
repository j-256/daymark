export const MINUTE = 60_000;
export const DAY = 1440 * MINUTE;
export const DELIVERY_WINDOW = 5 * MINUTE;
export const MAX_RULES = 128;
export const REMINDER_CACHE = "daymark-reminders-v1";
export const SNAPSHOT = "/reminders";

export type DeliveryRule = { time: string } & (
  | { cadence: "daily" }
  | { cadence: "weekdays"; weekdays: number[] }
  | { cadence: "interval"; interval: number; start: string }
);

export interface Schedule {
  timeZone: string;
  rules: DeliveryRule[];
}

export function showReminder(
  registration: ServiceWorkerRegistration,
  notice: { id: string; title?: string; body?: string },
) {
  return registration.showNotification(notice.title || "Daymark", {
    body: notice.body || "Open Daymark to check in.",
    tag: `daymark-${notice.id}`,
    icon: "/icon-192.png",
  });
}
