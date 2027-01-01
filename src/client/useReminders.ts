import { useEffect, useState } from "react";
import { REMINDER_CACHE as CACHE, SNAPSHOT, showReminder } from "../shared/push";
import { api, message } from "./api";
import { PREVIEW } from "./preview";
import { ENABLED, planReminders, type Reminder, type ReminderTracker, SENT } from "./reminders";
import type { Store } from "./storage";
import { currentWorkspace } from "./useDaymark";

const key = (workspace: string) => `daymark-reminders-${workspace}`;
const blocked =
  "Notifications are blocked. Allow them for Daymark in your browser or device settings.";
const unsupported =
  "Use a browser with Web Push. On iPhone or iPad, add Daymark to the Home Screen and open it from there.";

function read(workspace: string): Reminder[] {
  return JSON.parse(localStorage.getItem(key(workspace)) ?? "[]");
}
function enabled(workspace: string) {
  if (PREVIEW) return false;
  try {
    return localStorage.getItem(ENABLED) === workspace;
  } catch {
    return false;
  }
}
function support() {
  if (
    !(
      "serviceWorker" in navigator &&
      "Notification" in window &&
      "PushManager" in window &&
      "caches" in window &&
      "locks" in navigator
    )
  )
    return unsupported;
  if (Notification.permission === "denied") return blocked;
  return "";
}
async function registration() {
  const sw = await navigator.serviceWorker.getRegistration("/");
  if (!sw?.active) throw new Error("Daymark is still installing. Reopen it online and try again.");
  return sw;
}
async function requestPermission() {
  if (support()) throw new Error(support());
  if (
    Notification.permission !== "granted" &&
    (await Notification.requestPermission()) !== "granted"
  )
    throw new Error(
      Notification.permission === "denied"
        ? blocked
        : "Permission was not granted. Try again when ready.",
    );
}
async function subscribe(workspace: string) {
  await requestPermission();
  const sw = await registration();
  const { publicKey } = await api<{ publicKey: string }>("/api/push", undefined, workspace);
  const old = await sw.pushManager.getSubscription();
  if (old) {
    const oldKey = old.options.applicationServerKey;
    if (
      oldKey &&
      btoa(String.fromCharCode(...new Uint8Array(oldKey)))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "") === publicKey
    )
      return old;
    await old.unsubscribe();
  }
  return sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
}

async function publish(workspace: string, trackers: ReminderTracker[], force = false) {
  if (currentWorkspace() !== workspace || !enabled(workspace)) return;
  const { notices, rules } = planReminders(read(workspace), trackers);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const cache = await caches.open(CACHE);
  if (currentWorkspace() !== workspace) return;
  await cache.put(SNAPSHOT, Response.json({ timeZone, notices }));
  if (support()) throw new Error(support());
  if (!navigator.onLine) throw new Error("Reconnect to refresh notification delivery.");
  const subscription = await (await registration()).pushManager.getSubscription();
  if (!subscription)
    throw new Error("This device lost its subscription. Enable notifications again.");
  const { endpoint } = subscription;
  const body = { endpoint, timeZone, rules };
  const schedule = JSON.stringify(body);
  if (!force && localStorage.getItem(SENT) === schedule) return;
  localStorage.removeItem(SENT);
  await api("/api/push", body, workspace);
  localStorage.setItem(SENT, schedule);
}

export function useReminders(store: Store | null, trackers: ReminderTracker[], online: boolean) {
  const workspace = store?.accountId;
  const [, refresh] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const active = !!workspace && enabled(workspace);
  const problem = support();
  let rules: Reminder[] = [];
  try {
    if (workspace) rules = read(workspace);
  } catch {}
  useEffect(() => {
    if (!workspace || !store) return;
    let cancelled = false;
    const update = () => {
      if (!("locks" in navigator)) return;
      void navigator.locks
        .request(CACHE, async () => {
          if (cancelled || currentWorkspace() !== workspace) return;
          const saved = read(workspace);
          const known = new Set(trackers.map((item) => item.id));
          const missing = new Set(
            saved.map((rule) => rule.trackerId).filter((id) => !known.has(id)),
          );
          for (const id of missing) {
            if (!(await store.hasErased([id]))) missing.delete(id);
          }
          if (cancelled) return;
          if (missing.size) {
            localStorage.setItem(
              key(workspace),
              JSON.stringify(saved.filter((rule) => !missing.has(rule.trackerId))),
            );
            refresh((n) => n + 1);
          }
          await publish(workspace, trackers);
        })
        .then(
          () => {
            if (!cancelled) setError("");
          },
          (e) => {
            if (!cancelled) setError(message(e));
          },
        );
    };
    const storage = (event: StorageEvent) => {
      if (event.key === ENABLED || event.key === key(workspace)) {
        refresh((n) => n + 1);
        update();
      }
    };
    const focus = () => {
      refresh((n) => n + 1);
      update();
    };
    window.addEventListener("storage", storage);
    window.addEventListener("focus", focus);
    window.addEventListener("online", update);
    update();
    return () => {
      cancelled = true;
      window.removeEventListener("storage", storage);
      window.removeEventListener("focus", focus);
      window.removeEventListener("online", update);
    };
  }, [workspace, store, trackers]);

  async function change(
    action: "save" | "enable" | "disable" | "test",
    trackerId?: string,
    next?: Reminder[],
  ) {
    if (!workspace || busy) return false;
    setError("");
    setBusy(true);
    try {
      if (action === "test") {
        if (PREVIEW && next) {
          const [notice] = planReminders(next, trackers).notices;
          if (!notice) throw new Error("Choose an active slot to test this reminder.");
          await requestPermission();
          await showReminder(await registration(), notice);
          return true;
        }
        await (await registration()).showNotification("Daymark", {
          body: "Test notification",
          icon: "/icon-192.png",
        });
        return true;
      }
      if (PREVIEW && action !== "save") return false;
      if (action === "enable") await subscribe(workspace);
      await navigator.locks.request(CACHE, async () => {
        if (currentWorkspace() !== workspace) throw new Error("Workspace changed. Reopen Daymark.");
        if (action === "disable") {
          const sub = await (await registration()).pushManager.getSubscription();
          if (sub) {
            await api("/api/push", { endpoint: sub.endpoint, rules: [] }, workspace);
            await sub.unsubscribe();
          }
          await caches.delete(CACHE);
          localStorage.removeItem(SENT);
          localStorage.removeItem(ENABLED);
          return;
        }
        if (next && trackerId) {
          const updated = [...read(workspace).filter((r) => r.trackerId !== trackerId), ...next];
          planReminders(updated, trackers);
          localStorage.setItem(key(workspace), JSON.stringify(updated));
        }
        if (action === "enable") localStorage.setItem(ENABLED, workspace);
        if (enabled(workspace)) await publish(workspace, trackers, true);
      });
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      refresh((n) => n + 1);
      setBusy(false);
    }
  }
  return { available: !!workspace, active, rules, error, busy, change, problem, online };
}
export type Reminders = ReturnType<typeof useReminders>;
