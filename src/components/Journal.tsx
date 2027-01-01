import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { activityTime } from "../client/entry-time";
import {
  buildJournal,
  JOURNAL_KINDS,
  type JournalFilters,
  type JournalItem,
  journalIndex,
  journalMatches,
  journalPage,
  monthDays,
} from "../client/journal";
import { type ExtraEvent, localDay, type Operation } from "../shared/model";
import type { EntrySelection } from "./EntryForm";
import { StatusIcon } from "./ui";
import { type Records, selectionFor } from "./Views";

const PAGE_SIZE = 30;
const DAY_LENGTH = 10;
const SHORT_SCREEN = "(max-height: 779px)";
const DEFAULT_FILTERS: JournalFilters = { query: "", trackerId: "", kind: "all" };
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const monthFormat = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "long",
  timeZone: "UTC",
});
const dayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const monthName = (month: string) => monthFormat.format(new Date(`${month}-01`));
const dayName = (day: string) => dayFormat.format(new Date(day));
const entryCount = (count: number) => `${count} ${count === 1 ? "entry" : "entries"}`;

function Calendar({
  months,
  days,
  period,
  choose,
}: {
  months: string[];
  days: Map<string, number>;
  period: string;
  choose: (value: string) => void;
}) {
  const month = period.slice(0, 7) || months[0];
  const options = months.includes(month) ? months : [...months, month].sort().reverse();
  const index = options.indexOf(month);
  const today = localDay();
  const dates = monthDays(month);
  const active = dates.filter((day): day is string => Boolean(day && days.has(day)));
  const [focused, setFocused] = useState("");
  const tabStop = active.includes(focused) ? focused : active.includes(period) ? period : active[0];
  return (
    <section aria-label="Journal calendar" className="journal-calendar">
      <div className="journal-month">
        <button
          type="button"
          className="icon-button"
          aria-label="Previous month with entries"
          disabled={!options[index + 1]}
          onClick={() => choose(options[index + 1])}
        >
          <ChevronLeft />
        </button>
        <select
          aria-label="Journal month"
          value={month}
          onChange={(event) => choose(event.target.value)}
        >
          {options.map((value) => (
            <option key={value} value={value}>
              {monthName(value)}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="icon-button"
          aria-label="Next month with entries"
          disabled={!index}
          onClick={() => choose(options[index - 1])}
        >
          <ChevronRight />
        </button>
      </div>
      <div
        className="journal-grid"
        role="toolbar"
        aria-label="Days with entries. Use the arrow keys to move between dates."
      >
        {DAY_NAMES.map((name) => (
          <span key={name} aria-hidden="true">
            {name}
          </span>
        ))}
        {dates.map((day, i) => {
          if (!day) return <span key={`before-${DAY_NAMES[i]}`} aria-hidden="true" />;
          const count = days.get(day) ?? 0;
          const number = Number(day.slice(-2));
          if (!count)
            return (
              <span
                key={day}
                className="journal-date"
                aria-current={day === today ? "date" : undefined}
              >
                {number}
              </span>
            );
          return (
            <button
              key={day}
              className="journal-date"
              type="button"
              aria-current={day === today ? "date" : undefined}
              aria-label={`${dayName(day)}, ${entryCount(count)}`}
              title={entryCount(count)}
              aria-pressed={day === period}
              tabIndex={day === tabStop ? 0 : -1}
              onFocus={() => setFocused(day)}
              onKeyDown={(event) => {
                const position = active.indexOf(day);
                const target = {
                  ArrowLeft: position - 1,
                  ArrowRight: position + 1,
                  ArrowUp: active.findLastIndex((candidate) => dates.indexOf(candidate) <= i - 7),
                  ArrowDown: active.findIndex((candidate) => dates.indexOf(candidate) >= i + 7),
                  Home: 0,
                  End: active.length - 1,
                }[event.key];
                if (typeof target !== "number") return;
                event.preventDefault();
                event.currentTarget.parentElement?.querySelectorAll("button")[target]?.focus();
              }}
              onClick={() => choose(day === period ? month : day)}
            >
              {number}
              <span className="journal-dots" aria-hidden="true">
                <i />
                {count > 1 && <i />}
                {count > 2 && <i />}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function highlighted(text: string, pattern: RegExp | null) {
  if (!pattern) return text;
  const parts = [];
  let offset = 0;
  for (const match of text.matchAll(pattern)) {
    parts.push(text.slice(offset, match.index), <mark key={match.index}>{match[0]}</mark>);
    offset = match.index + match[0].length;
  }
  return [...parts, text.slice(offset)];
}

interface HistoryActions {
  records: Records;
  edit: (selection: EntrySelection) => void;
  review: (key: string) => void;
}

export function HistoryAction({
  item,
  records,
  edit,
  review,
}: HistoryActions & { item: JournalItem }) {
  const action = item.reviewKey ? "Review" : "Edit";
  if (!item.reviewKey && (!item.tracker || (item.slotId && !item.slot))) return null;
  const open = () => {
    if (item.reviewKey) return review(item.reviewKey);
    const { trackerId, tracker, slot, day } = item;
    if (!tracker) return;
    if (slot) return edit(selectionFor(records, { trackerId, tracker, slot }, day));
    const record = records.get(`event/${item.key}`);
    if (!record?.value) return;
    const event = record.value as ExtraEvent;
    edit({
      trackerId,
      tracker,
      slot: tracker.slots[0],
      day,
      event: { key: item.key, value: event },
      parents: record.heads.map((head) => head.id),
      value: {
        state: "confirmed",
        note: event.note,
        occurredAt: event.occurredAt,
        inventory: event.inventory,
      },
    });
  };
  return (
    <button
      type="button"
      className="text-button"
      aria-label={`${action} ${item.name}, ${item.slotLabel}, ${item.day}`}
      onClick={open}
    >
      {action}
    </button>
  );
}

function JournalRow({
  item,
  pattern,
  match,
  ...actions
}: HistoryActions & {
  item: JournalItem;
  pattern: RegExp | null;
  match: boolean;
}) {
  const status =
    item.state === "conflict"
      ? "Conflicting edits"
      : item.state[0].toUpperCase() + item.state.slice(1);
  return (
    <article className="journal-entry" data-state={item.state}>
      <div className="history-copy">
        <h3>{highlighted(item.name, pattern)}</h3>
        <p className="item-meta">
          {highlighted(item.slotLabel, pattern)}
          {item.tracker?.archived && " / Archived"}
          {match && <strong className="good"> / Match</strong>}
        </p>
        {item.note && <p className="history-note">{highlighted(item.note, pattern)}</p>}
      </div>
      <div className="journal-state">
        <span className="status-face" aria-label={status} role="img" title={status}>
          <StatusIcon state={item.state} />
        </span>
        {item.occurredAt && (
          <time dateTime={item.occurredAt}>{activityTime(item.occurredAt, item.day)}</time>
        )}
      </div>
      <HistoryAction item={item} {...actions} />
    </article>
  );
}

export function Journal({
  records,
  operations,
  edit,
  review,
}: HistoryActions & { operations: Operation[] }) {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [period, setPeriod] = useState("");
  const [wholeDay, setWholeDay] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [expanded, setExpanded] = useState(() => !matchMedia(SHORT_SCREEN).matches);
  const title = useRef<HTMLDivElement>(null);
  const summary = useRef<HTMLParagraphElement>(null);
  const scopedDay = period.length === DAY_LENGTH;
  useLayoutEffect(() => {
    if (period.length !== DAY_LENGTH) return;
    summary.current?.focus({ preventScroll: true });
    summary.current?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [period]);
  const history = useMemo(() => buildJournal(records, operations), [records, operations]);
  const { trackers, byDay } = useMemo(() => journalIndex(history), [history]);
  const matches = useMemo(() => journalMatches(history, filters), [history, filters]);
  const page = journalPage(byDay, matches, period, wholeDay, limit);
  const firstPage = () => {
    setWholeDay("");
    setLimit(PAGE_SIZE);
    if (document.documentElement.dataset.layoutSize === "wide") {
      title.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  };
  const choose = (value: string) => {
    setPeriod(value);
    firstPage();
  };
  const change = (patch: Partial<JournalFilters>) => {
    setFilters({ ...filters, ...patch });
    firstPage();
  };
  const reset = () => {
    setFilters(DEFAULT_FILTERS);
    choose("");
  };
  const scope = !period ? "All dates" : scopedDay ? dayName(period) : monthName(period);
  const filtered = filters.query || filters.trackerId || filters.kind !== "all" || period;
  const calendar = Boolean(matches.months.length || period);
  return (
    <>
      <div className="page-title" ref={title}>
        <h1>Journal</h1>
        {filtered && (
          <button className="text-button" type="button" onClick={reset}>
            Clear filters
          </button>
        )}
        {calendar && (
          <button
            type="button"
            className="text-button journal-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <CalendarDays />
            Calendar
            <ChevronDown />
          </button>
        )}
      </div>
      {!history.length && !filtered ? (
        <p className="empty">
          Your entries will appear here. Confirm a slot or save a note to start your journal.
        </p>
      ) : (
        <div className="journal">
          <div className="journal-tools">
            <div className="journal-search">
              <Search />
              <input
                type="search"
                aria-label="Search journal"
                placeholder="Search notes, trackers, and slots"
                autoComplete="off"
                spellCheck={false}
                maxLength={160}
                value={filters.query}
                onChange={(event) => change({ query: event.target.value })}
              />
            </div>
            <div className="journal-filters">
              <select
                aria-label="Journal tracker"
                value={filters.trackerId}
                onChange={(event) => change({ trackerId: event.target.value })}
              >
                <option value="">All trackers</option>
                {filters.trackerId && !trackers.some(([id]) => id === filters.trackerId) && (
                  <option value={filters.trackerId}>No entries left</option>
                )}
                {trackers.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Entry type"
                value={filters.kind}
                onChange={(event) => change({ kind: event.target.value as JournalFilters["kind"] })}
              >
                {Object.entries(JOURNAL_KINDS).map(([id, label]) => (
                  <option value={id} key={id}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            {calendar && (
              <div className="journal-picker" data-expanded={expanded}>
                <Calendar
                  months={matches.months}
                  days={matches.days}
                  period={period}
                  choose={choose}
                />
              </div>
            )}
          </div>
          <section aria-label="Journal entries" className="journal-results">
            <div className="journal-summary">
              <p ref={summary} tabIndex={-1} aria-live="polite" aria-atomic="true">
                <strong>{scope}</strong> /{" "}
                {page.expanded
                  ? `${page.count} ${page.count === 1 ? "match" : "matches"}`
                  : entryCount(page.count)}
              </p>
              {period ? (
                <button type="button" className="text-button" onClick={() => choose("")}>
                  All dates
                </button>
              ) : (
                matches.months.length > 1 && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => choose(matches.months[0])}
                  >
                    Show {monthName(matches.months[0])}
                  </button>
                )
              )}
            </div>
            {!page.count && (
              <p className="empty">No matching entries. Try another search or clear the filters.</p>
            )}
            {page.days.map(({ day, total, canExpand, matching, items }) => (
              <div key={day}>
                {(!scopedDay || canExpand) && (
                  <div className="journal-heading">
                    <h2>
                      {scopedDay ? (
                        `${entryCount(total)} this day`
                      ) : (
                        <time dateTime={day}>{dayName(day)}</time>
                      )}
                    </h2>
                    {canExpand && (
                      <button
                        type="button"
                        className="text-button"
                        aria-expanded={Boolean(matching)}
                        aria-label={`${matching ? "Matches only" : "Show full day"} for ${dayName(day)}`}
                        onClick={() => setWholeDay(matching ? "" : day)}
                      >
                        {matching ? "Matches only" : "Show full day"}
                      </button>
                    )}
                  </div>
                )}
                {items.map((item) => (
                  <JournalRow
                    key={`${item.trackerId}/${item.key}`}
                    item={item}
                    pattern={!matching || matching.has(item) ? matches.highlight : null}
                    match={Boolean(matching?.has(item))}
                    records={records}
                    edit={edit}
                    review={review}
                  />
                ))}
              </div>
            ))}
            {page.more && (
              <button
                type="button"
                className="text-button"
                onClick={() => setLimit(limit + PAGE_SIZE)}
              >
                Show older entries
              </button>
            )}
          </section>
        </div>
      )}
    </>
  );
}
