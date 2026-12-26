import { Temporal } from "@js-temporal/polyfill";
import { DELIVERY_WINDOW, type DeliveryRule } from "./push";

function eligibleDay(rule: DeliveryRule, date: Temporal.PlainDate) {
  if (rule.cadence === "interval") {
    const start = Temporal.PlainDate.from(rule.start);
    const elapsed = start.until(date).days;
    if (elapsed <= 0) return start;
    const remainder = elapsed % rule.interval;
    return remainder ? date.add({ days: rule.interval - remainder }) : date;
  }
  if (rule.cadence === "weekdays") {
    const offset = Math.min(...rule.weekdays.map((day) => (day + 7 - date.dayOfWeek) % 7));
    return date.add({ days: offset });
  }
  return date;
}

// Calendar arithmetic keeps the wall time fixed across offset changes
export function nextOccurrence(rule: DeliveryRule, timeZone: string, after: number): number {
  let date = Temporal.Instant.fromEpochMilliseconds(after)
    .toZonedDateTimeISO(timeZone)
    .toPlainDate();
  const time = Temporal.PlainTime.from(rule.time);
  for (;;) {
    date = eligibleDay(rule, date);
    const wall = date.toPlainDateTime(time);
    const instant = wall.toZonedDateTime(timeZone);
    // Compatible disambiguation selects the first repeated minute and shifts gaps forward
    if (instant.epochMilliseconds > after && instant.toPlainDateTime().equals(wall))
      return instant.epochMilliseconds;
    date = date.add({ days: 1 });
  }
}

export function deliveryWindow<T extends { rule: DeliveryRule }>(
  entries: T[],
  timeZone: string,
  now: number,
  earliest = now - DELIVERY_WINDOW + 1,
) {
  let latest = -Infinity;
  let next = Infinity;
  const due: T[] = [];
  for (const entry of entries) {
    let at = nextOccurrence(entry.rule, timeZone, Math.max(earliest - 1, now - DELIVERY_WINDOW));
    if (at <= now) {
      if (at > latest) {
        due.length = 0;
        latest = at;
      }
      if (at === latest) due.push(entry);
      at = nextOccurrence(entry.rule, timeZone, now);
    }
    next = Math.min(next, at);
  }
  return { next, latest, due };
}
