import {
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  CloudCheck,
  CloudOff,
  HardDrive,
  LayoutGrid,
  ListChecks,
  LogIn,
  Package,
  Plus,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { message } from "./client/api";
import { applyAppearance, preference, THEME_KEY } from "./client/appearance";
import { consumptionFor, stockBalances } from "./client/inventory";
import { applyLayout, LAYOUT_KEY, type Layout, layoutPreference } from "./client/layout";
import { isAdminPath, useNavigation } from "./client/navigation";
import { type MoveDirection, reorderChanges } from "./client/ordering";
import { PREVIEW } from "./client/preview";
import { useDaymark } from "./client/useDaymark";
import { useRecovery } from "./client/useRecovery";
import { useReminders } from "./client/useReminders";
import { Admin } from "./components/Admin";
import { Conflicts } from "./components/Conflicts";
import { EntryForm, type EntrySelection } from "./components/EntryForm";
import { HistoryDetails } from "./components/HistoryDetails";
import { Inventory } from "./components/Inventory";
import { Journal } from "./components/Journal";
import { Login } from "./components/Login";
import { Patterns } from "./components/Patterns";
import { QuickSettings } from "./components/QuickSettings";
import { RecentHistory } from "./components/RecentHistory";
import { RecoveryNotice } from "./components/Recovery";
import { Settings, type Theme } from "./components/Settings";
import { TrackerForm, type TrackerItem } from "./components/TrackerForm";
import { Trackers } from "./components/Trackers";
import { ErrorMessage, Sheet, StatusButton } from "./components/ui";
import {
  entryRecord,
  selectionFor,
  statusFor,
  Today,
  type TrackerRow,
  Weeks,
} from "./components/Views";
import {
  type Entry,
  entryKey,
  localDay,
  materialize,
  shiftDay,
  type Tracker,
} from "./shared/model";

interface Toast {
  source?: EntrySelection;
  text: string;
  undo?: () => Promise<void>;
}
export function App() {
  const daymark = useDaymark();
  const { tab, navigate } = useNavigation();
  const admin = !PREVIEW && isAdminPath(location.pathname);
  const previousAccount = useRef(daymark.account?.id);
  const previousTab = useRef(tab);
  const [theme, setTheme] = useState<Theme>(preference);
  const [layout, setLayout] = useState<Layout>(layoutPreference);
  const [trackerEdit, setTrackerEdit] = useState<TrackerItem | "new" | null>(null);
  const [entryEdit, setEntryEdit] = useState<EntrySelection | null>(null);
  const [history, setHistory] = useState<{ trackerId: string; day: string } | null>(null);
  const [recent, setRecent] = useState<{ trackerId: string; slotId?: string; day?: string } | null>(
    null,
  );
  const [review, setReview] = useState<boolean | string>(false);
  const [syncDetails, setSyncDetails] = useState(false);
  const [yesterday, setYesterday] = useState<string | null>(null);
  const [extraPicker, setExtraPicker] = useState(false);
  const [login, setLogin] = useState(false);
  const [archived, setArchived] = useState(false);
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState("");
  const [trackersBusy, setTrackersBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const records = useMemo(() => materialize(daymark.operations), [daymark.operations]);
  const balances = useMemo(() => stockBalances(daymark.operations), [daymark.operations]);
  const lowStock = [...balances.values()].filter(
    (balance) =>
      !balance.item.archived && !balance.uncertain && balance.quantity <= balance.item.lowStock,
  );
  const conflicts = [...records.values()].filter((record) => record.conflict);
  const allTrackers = useMemo<TrackerItem[]>(
    () =>
      [...records.values()]
        .filter((record) => record.kind === "tracker" && record.value)
        .map((record) => ({
          id: record.key,
          value: record.value as Tracker,
          parents: record.heads.map((op) => op.id),
        }))
        .sort((a, b) => a.value.order - b.value.order || a.value.name.localeCompare(b.value.name)),
    [records],
  );
  const canSchedule = daymark.account && daymark.sync.status !== "auth";
  const reminders = useReminders(
    !admin && (PREVIEW || canSchedule) ? daymark.store : null,
    allTrackers,
    daymark.online,
  );
  const activeTrackers = allTrackers.filter((item) => !item.value.archived);
  const activeCategory = activeTrackers.some((item) => item.value.category === category)
    ? category
    : "";
  const visibleTrackers = activeTrackers.filter(
    (item) => !activeCategory || item.value.category === activeCategory,
  );
  const rows: TrackerRow[] = visibleTrackers.flatMap((item) =>
    item.value.slots.map((slot) => ({ trackerId: item.id, tracker: item.value, slot })),
  );
  const historyRows: TrackerRow[] = [...rows];
  for (const item of tab === "weeks" || tab === "patterns" ? visibleTrackers : []) {
    const activeIds = new Set(item.value.slots.map((slot) => slot.id));
    const retired = new Set<string>();
    for (const record of records.values())
      if (record.kind === "entry" && record.key.startsWith(`${item.id}/`)) {
        const slotId = record.key.split("/")[2];
        if (!activeIds.has(slotId)) retired.add(slotId);
      }
    for (const id of retired) {
      const old = daymark.operations
        .filter((op) => op.kind === "tracker" && op.key === item.id)
        .flatMap((op) => (op.value as Tracker).slots)
        .find((slot) => slot.id === id);
      historyRows.push({
        trackerId: item.id,
        tracker: item.value,
        slot: old ?? { id, name: "Retired", time: "" },
        retired: true,
      });
    }
  }
  const trackersById = new Map(allTrackers.map((item) => [item.id, item.value]));
  useLayoutEffect(() => {
    const update = () => applyLayout(layout);
    update();
    try {
      localStorage.setItem(LAYOUT_KEY, layout);
    } catch {}
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [layout]);
  useEffect(() => {
    applyAppearance(theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {}
    const media = matchMedia("(prefers-color-scheme: dark)");
    const change = () => applyAppearance(theme);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, [theme]);
  const closePanels = useCallback(() => {
    setTrackerEdit(null);
    setEntryEdit(null);
    setHistory(null);
    setRecent(null);
    setReview(false);
    setSyncDetails(false);
    setExtraPicker(false);
    setYesterday(null);
    setLogin(false);
  }, []);
  useEffect(() => {
    const missing = (id: string) => !records.has(`tracker/${id}`);
    if (trackerEdit && trackerEdit !== "new" && missing(trackerEdit.id)) setTrackerEdit(null);
    if (entryEdit && missing(entryEdit.trackerId)) setEntryEdit(null);
    if (recent && missing(recent.trackerId)) setRecent(null);
    if (history && missing(history.trackerId)) setHistory(null);
  }, [records, trackerEdit, entryEdit, recent, history]);
  useEffect(() => {
    if (previousTab.current !== tab) {
      previousTab.current = tab;
      closePanels();
    }
  }, [tab, closePanels]);
  useEffect(() => {
    if (!daymark.account?.id && daymark.loading) return;
    closePanels();
    setToast(null);
    setCategory("");
    setArchived(false);
    if (previousAccount.current !== daymark.account?.id) {
      previousAccount.current = daymark.account?.id;
      navigate("today", { replace: true });
    }
  }, [daymark.account?.id, daymark.loading, closePanels, navigate]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  const notify = (text: string, undo?: Toast["undo"]) => setToast({ text, undo });
  useEffect(() => {
    if (admin || !("serviceWorker" in navigator)) return;
    const openToday = (event: MessageEvent) => {
      if (event.data !== "daymark:today" || event.source !== navigator.serviceWorker.controller)
        return;
      closePanels();
      setCategory("");
      navigate("today");
    };
    navigator.serviceWorker.addEventListener("message", openToday);
    return () => navigator.serviceWorker.removeEventListener("message", openToday);
  }, [admin, closePanels, navigate]);
  const recovery = useRecovery(daymark, notify);
  const mark = async (row: TrackerRow, day: string, cycle: boolean) => {
    const key = entryKey(row.trackerId, day, row.slot.id);
    if (busy === key) return;
    const state = statusFor(records, row, day);
    if (state === "conflict") {
      setReview(true);
      return;
    }
    const previous = (entryRecord(records, row, day)?.value as Entry | null) ?? {
      state: "unknown" as const,
      note: "",
      occurredAt: null,
    };
    const next = cycle
      ? state === "unknown"
        ? "confirmed"
        : state === "confirmed"
          ? "skipped"
          : "unknown"
      : state === "confirmed"
        ? "unknown"
        : "confirmed";
    const inventory = consumptionFor(row.tracker, previous, next === "confirmed");
    setBusy(key);
    try {
      const op = await daymark.save(
        "entry",
        key,
        {
          state: next,
          ...(inventory ? { inventory } : {}),
          note: previous.note,
          occurredAt: next === "confirmed" && day === localDay() ? new Date().toISOString() : null,
        },
        entryRecord(records, row, day)?.heads.map((head) => head.id) ?? [],
      );
      setToast({
        text: `${row.tracker.name}${day === localDay() ? "" : ` / ${day}`}: ${next}`,
        undo: async () => {
          await daymark.save("entry", key, previous, [op.id]);
        },
      });
    } catch (e) {
      notify(`Not saved: ${message(e)}`);
    } finally {
      setBusy("");
    }
  };
  const editEntry = (value: EntrySelection) => {
    if (value.extra) setExtraPicker(true);
    else setEntryEdit(value);
  };
  const changeArchive = async (items: TrackerItem[], archive: boolean) => {
    if (trackersBusy || !items.length) return false;
    setTrackersBusy(true);
    try {
      const edits = await daymark.saveBatch(
        items.map((item) => ({
          kind: "tracker",
          key: item.id,
          value: { ...item.value, archived: archive },
          parents: item.parents,
        })),
      );
      const count = items.length === 1 ? "Tracker" : `${items.length} trackers`;
      notify(`${count} ${archive ? "archived" : "restored"}`, async () => {
        await daymark.saveBatch(
          edits.map((edit, index) => ({
            kind: "tracker",
            key: edit.key,
            value: items[index].value,
            parents: [edit.id],
          })),
        );
      });
      return true;
    } catch (e) {
      notify(`Not saved: ${message(e)}`);
      return false;
    } finally {
      setTrackersBusy(false);
    }
  };
  const moveTracker = async (id: string, direction: MoveDirection) => {
    if (trackersBusy) return;
    const changes = reorderChanges(
      allTrackers.filter((item) => item.value.archived === archived),
      id,
      direction,
    );
    if (!changes.length) return;
    const name = allTrackers.find((item) => item.id === id)?.value.name ?? "Tracker";
    setTrackersBusy(true);
    try {
      await daymark.saveBatch(changes);
      notify(`${name} moved ${direction}`);
    } catch (error) {
      notify(`Order not saved: ${message(error)}`);
    } finally {
      setTrackersBusy(false);
    }
  };
  const syncLabel = !daymark.online
    ? `Offline${daymark.sync.pending ? ` / ${daymark.sync.pending}` : ""}`
    : daymark.sync.status === "synced"
      ? "Synced"
      : daymark.sync.status === "auth"
        ? "Sign in"
        : daymark.sync.status === "error"
          ? "Sync issue"
          : "Syncing";
  const recentTracker = recent && trackersById.get(recent.trackerId);
  const recentDay = recent?.day;
  const recentRow = rows.find(
    (row) => row.trackerId === recent?.trackerId && row.slot.id === recent.slotId,
  );
  const notice = toast && daymark.store && (
    <div className="toast" role="status">
      <span>{toast.text}</span>
      {toast.undo && (
        <button
          type="button"
          onClick={() => {
            setToast(null);
            void toast.undo?.().catch((e) => setToast({ text: message(e), source: toast.source }));
          }}
        >
          Undo
        </button>
      )}
    </div>
  );
  const common = { rows, records, busy, mark, edit: editEntry, review: () => setReview(true) };
  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Daymark home">
          <LayoutGrid />
          Daymark
        </a>
        {daymark.account && (
          <button
            type="button"
            className={`sync-chip${daymark.sync.status === "error" || daymark.sync.status === "auth" ? " attention" : ""}`}
            data-testid="sync-status"
            onClick={() => setSyncDetails(true)}
          >
            {!daymark.online ? (
              <CloudOff />
            ) : daymark.sync.status === "synced" ? (
              <CloudCheck />
            ) : (
              <RefreshCw className={daymark.sync.status === "syncing" ? "spin" : ""} />
            )}
            <span>{syncLabel}</span>
          </button>
        )}
        {!daymark.account && (
          <>
            <button
              type="button"
              className="sync-chip"
              data-testid="local-status"
              onClick={() => navigate("settings")}
            >
              <HardDrive />
              <span>{PREVIEW ? "Preview" : "On this device"}</span>
            </button>
            {!PREVIEW && (
              <button
                type="button"
                className="icon-button"
                aria-label="Sign in for sync"
                title="Sign in for sync"
                onClick={() => setLogin(true)}
              >
                <LogIn />
              </button>
            )}
          </>
        )}
        {daymark.store && (
          <button
            className="icon-button"
            type="button"
            aria-label="Add tracker"
            onClick={() => setTrackerEdit("new")}
          >
            <Plus />
          </button>
        )}
        <QuickSettings
          view={tab}
          theme={theme}
          setTheme={setTheme}
          layout={layout}
          setLayout={setLayout}
          canSync={Boolean(daymark.account && daymark.store && daymark.online)}
          syncing={daymark.sync.status === "syncing"}
          sync={() => void daymark.synchronize()?.catch((error) => notify(message(error)))}
          canOpenSettings={Boolean(daymark.store)}
          allSettings={() => navigate("settings")}
        />
      </header>
      {daymark.store && tab !== "settings" && !admin && (
        <RecoveryNotice recovery={recovery} open={() => navigate("settings")} />
      )}
      {admin ? (
        <Admin daymark={daymark} />
      ) : daymark.loading && !daymark.account ? (
        <main className="view">
          <p className="empty">Opening Daymark...</p>
        </main>
      ) : !daymark.store ? (
        <main className="view">
          <p className="empty">Opening your local history...</p>
          <ErrorMessage text={daymark.failure} />
        </main>
      ) : (
        <>
          <main className="view" id={tab} key={tab}>
            <div className="view-content">
              <ErrorMessage text={daymark.failure} />
              {conflicts.length > 0 && (
                <button
                  className="conflict-banner"
                  type="button"
                  aria-label={`Review ${conflicts.length} conflicting edits`}
                  onClick={() => setReview(true)}
                >
                  <TriangleAlert />
                  <span>
                    {conflicts.length} conflicting edit{conflicts.length === 1 ? "" : "s"} to review
                  </span>
                </button>
              )}
              {(tab === "today" || tab === "weeks" || tab === "patterns") &&
                activeTrackers.length > 1 && (
                  <div className="filter-row">
                    <select
                      aria-label="Filter category"
                      value={activeCategory}
                      onChange={(event) => setCategory(event.target.value)}
                    >
                      <option value="">All categories</option>
                      {[...new Set(activeTrackers.map((item) => item.value.category))].map(
                        (value) => (
                          <option value={value} key={value}>
                            {value || "Personal"}
                          </option>
                        ),
                      )}
                    </select>
                  </div>
                )}
              {tab === "today" && lowStock.length > 0 && (
                <button
                  type="button"
                  className="stock-notice"
                  onClick={() => navigate("inventory")}
                >
                  {lowStock.length} medication{lowStock.length === 1 ? "" : "s"} low on stock
                </button>
              )}
              {tab === "inventory" && (
                <Inventory daymark={daymark} notify={notify} review={() => setReview(true)} />
              )}
              {tab === "today" && (
                <Today
                  key={activeCategory}
                  {...common}
                  extraHistory={(trackerId) => setRecent({ trackerId })}
                  hasArchived={activeTrackers.length < allTrackers.length}
                  manageTrackers={(showArchived) => {
                    setArchived(showArchived);
                    navigate("trackers");
                  }}
                  recordYesterday={() => setYesterday(shiftDay(localDay(), -1))}
                  history={(row, day) =>
                    setRecent({ trackerId: row.trackerId, slotId: row.slot.id, day })
                  }
                  add={() => setTrackerEdit("new")}
                />
              )}
              {tab === "weeks" && (
                <Weeks
                  {...common}
                  rows={historyRows}
                  details={(row, day) => setHistory({ trackerId: row.trackerId, day })}
                />
              )}
              {tab === "patterns" && (
                <Patterns items={visibleTrackers} rows={historyRows} records={records} />
              )}
              {tab === "journal" && (
                <Journal
                  records={records}
                  operations={daymark.operations}
                  edit={setEntryEdit}
                  review={setReview}
                />
              )}
              {tab === "trackers" && (
                <>
                  <Trackers
                    key={archived ? "archived" : "active"}
                    daymark={daymark}
                    notify={notify}
                    reminders={reminders}
                    items={allTrackers.filter((item) => item.value.archived === archived)}
                    archived={archived}
                    add={() => setTrackerEdit("new")}
                    edit={setTrackerEdit}
                    changeArchive={changeArchive}
                    move={moveTracker}
                    history={(trackerId) => setRecent({ trackerId })}
                    busy={trackersBusy}
                  />
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={archived}
                      onChange={(event) => setArchived(event.target.checked)}
                    />
                    Show archived trackers
                  </label>
                </>
              )}
              {tab === "settings" && (
                <Settings
                  reminders={reminders}
                  recovery={recovery}
                  daymark={daymark}
                  theme={theme}
                  setTheme={setTheme}
                  layout={layout}
                  setLayout={setLayout}
                  notify={notify}
                  signIn={() => setLogin(true)}
                />
              )}
            </div>
          </main>
          <nav className="tabs" aria-label="Main navigation">
            {(
              [
                { id: "today", label: "Today", icon: ListChecks },
                { id: "weeks", label: "Weeks", icon: CalendarDays },
                { id: "journal", label: "Journal", icon: BookOpen },
                { id: "patterns", label: "Patterns", icon: ChartNoAxesCombined },
                { id: "inventory", label: "Inventory", icon: Package },
                { id: "trackers", label: "Trackers", icon: LayoutGrid },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={tab === item.id ? "page" : undefined}
                onClick={() => navigate(item.id)}
              >
                <item.icon />
                {item.label}
              </button>
            ))}
          </nav>
        </>
      )}
      {!history && !entryEdit && notice}
      {trackerEdit && (
        <TrackerForm
          daymark={daymark}
          item={trackerEdit === "new" ? undefined : trackerEdit}
          close={() => setTrackerEdit(null)}
          notify={notify}
        />
      )}
      {recent && recentTracker && (
        <RecentHistory
          trackerId={recent.trackerId}
          tracker={recentTracker}
          records={records}
          operations={daymark.operations}
          close={() => setRecent(null)}
          selected={recentRow && recentDay ? { row: recentRow, day: recentDay } : undefined}
          review={(key) => {
            setRecent(null);
            setReview(key);
          }}
          edit={(entry) => {
            setRecent(null);
            setEntryEdit(entry);
          }}
        />
      )}
      {history && !entryEdit && !review && (
        <HistoryDetails
          notice={toast?.source?.trackerId === history.trackerId && notice}
          trackerId={history.trackerId}
          rows={historyRows.filter((row) => row.trackerId === history.trackerId)}
          records={records}
          day={history.day}
          selectDay={(day) => setHistory({ ...history, day })}
          edit={setEntryEdit}
          review={() => setReview(true)}
          close={() => setHistory(null)}
        />
      )}
      {entryEdit && (
        <EntryForm
          notice={toast?.source === entryEdit && notice}
          daymark={daymark}
          selection={entryEdit}
          close={() => setEntryEdit(null)}
          notify={(text, undo) => setToast({ text, undo, source: entryEdit })}
        />
      )}
      {review && (
        <Conflicts
          daymark={daymark}
          records={conflicts}
          preferredKey={typeof review === "string" ? review : undefined}
          trackers={trackersById}
          close={() => setReview(false)}
          notify={notify}
        />
      )}
      {yesterday && (
        <Sheet title="Record for yesterday" close={() => setYesterday(null)}>
          <p className="muted">
            <time dateTime={yesterday}>{yesterday}</time>
          </p>
          <p className="hint">
            Tap a mark to confirm or clear it. Select a name to edit the entry.
          </p>
          {rows.map((row) => {
            const state = statusFor(records, row, yesterday);
            const name = [row.tracker.name, row.slot.name, row.slot.time]
              .filter(Boolean)
              .join(" / ");
            return (
              <div className="log-row" key={`${row.trackerId}/${row.slot.id}`}>
                <button
                  type="button"
                  className="item-copy"
                  onClick={() => {
                    setYesterday(null);
                    if (state === "conflict") setReview(true);
                    else setEntryEdit(selectionFor(records, row, yesterday));
                  }}
                >
                  <span className="item-name">{name}</span>
                </button>
                <StatusButton
                  state={state}
                  label={name}
                  day={yesterday}
                  disabled={busy === entryKey(row.trackerId, yesterday, row.slot.id)}
                  onClick={async () => {
                    await mark(row, yesterday, false);
                    setYesterday(null);
                  }}
                />
              </div>
            );
          })}
        </Sheet>
      )}
      {extraPicker && (
        <Sheet title="Log another occurrence" close={() => setExtraPicker(false)}>
          {activeTrackers.map((item) => (
            <button
              className="list-action"
              key={item.id}
              type="button"
              onClick={() => {
                setExtraPicker(false);
                setEntryEdit({
                  ...selectionFor(
                    records,
                    { trackerId: item.id, tracker: item.value, slot: item.value.slots[0] },
                    localDay(),
                  ),
                  extra: true,
                  value: { state: "confirmed", note: "", occurredAt: new Date().toISOString() },
                });
              }}
            >
              {item.value.name}
            </button>
          ))}
        </Sheet>
      )}
      {syncDetails && (
        <Sheet title="Sync status" close={() => setSyncDetails(false)}>
          <p>
            {daymark.online
              ? daymark.sync.status === "synced"
                ? "All local edits have reached the server."
                : "Your edits are saved on this browser."
              : "You're offline. Keep logging; edits will sync when connected."}
          </p>
          <p className="muted">
            {daymark.sync.pending} pending edit{daymark.sync.pending === 1 ? "" : "s"}
          </p>
          {daymark.sync.message && <p className="notice">{daymark.sync.message}</p>}
          {daymark.sync.lastSynced && (
            <p className="hint">
              Last synced {new Date(daymark.sync.lastSynced).toLocaleTimeString()}
            </p>
          )}
          {daymark.sync.status === "auth" ? (
            <>
              <button
                className="primary"
                type="button"
                onClick={() => {
                  setSyncDetails(false);
                  setLogin(true);
                }}
              >
                Sign in to Daymark
              </button>
              <a className="list-action" href="/?access-login=1">
                Refresh Access sign-in
              </a>
            </>
          ) : (
            <button
              type="button"
              className="primary"
              disabled={!daymark.online}
              onClick={() => void daymark.synchronize()?.catch(() => {})}
            >
              Sync now
            </button>
          )}
        </Sheet>
      )}
      {!PREVIEW && login && (
        <Sheet title="Online sync" close={() => setLogin(false)}>
          <Login signIn={daymark.signIn} close={() => setLogin(false)} />
        </Sheet>
      )}
    </div>
  );
}
