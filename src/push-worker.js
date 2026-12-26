import { REMINDER_CACHE, SNAPSHOT, showReminder } from "./shared/push";
import { deliveryWindow } from "./shared/recurrence";

async function showReminders() {
  let due = [];
  try {
    const snapshot = await caches.match(SNAPSHOT, { cacheName: REMINDER_CACHE });
    if (snapshot) {
      const { timeZone, notices } = await snapshot.json();
      due = deliveryWindow(notices, timeZone, Date.now()).due;
    }
  } catch {
    // A missing or unreadable schedule must only produce a private check-in
  }
  // Push subscriptions require a visible notification, including after cache eviction
  if (!due.length) due.push({ id: "check-in" });
  await Promise.all(due.map((notice) => showReminder(self.registration, notice)));
}
self.addEventListener("push", (event) => event.waitUntil(showReminders()));
