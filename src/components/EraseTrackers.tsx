import { useState } from "react";
import { message } from "../client/api";
import { activityHistory } from "../client/history";
import { formatQuantity, stockBalances } from "../client/inventory";
import type { Daymark } from "../client/useDaymark";
import { MAX_ERASE_TRACKERS, trackerOwner } from "../shared/erasure";
import { materialize, type Operation } from "../shared/model";
import type { TrackerItem } from "./TrackerForm";
import { ErrorMessage, Sheet } from "./ui";

function deletionPreview(items: TrackerItem[], snapshot: Operation[]) {
  const ids = new Set(items.map((item) => item.id));
  const records = materialize(snapshot);
  const count = activityHistory(records).filter((item) => ids.has(item.trackerId)).length;
  const supplies = new Set<string>();
  for (const record of records.values()) {
    if (record.kind !== "entry" && record.kind !== "event") continue;
    for (const op of record.heads) {
      if (ids.has(trackerOwner(op) ?? "") && "inventory" in op.value && op.value.inventory)
        supplies.add(op.value.inventory.itemId);
    }
  }
  const before = stockBalances(snapshot);
  const after = stockBalances(snapshot.filter((op) => !ids.has(trackerOwner(op) ?? "")));
  const changes = new Map<string, string>();
  let uncertain = false;
  for (const id of supplies) {
    const balance = before.get(id);
    const next = after.get(id);
    if (!balance || balance.uncertain || !next || next.uncertain) uncertain = true;
    else if (balance.quantity !== next.quantity)
      changes.set(
        id,
        `${balance.item.name} increases from ${formatQuantity(balance.quantity)} to ${formatQuantity(next.quantity)} ${balance.item.unit}.`,
      );
  }
  return { count, changes, uncertain };
}

export function EraseTrackers({
  daymark,
  items,
  snapshot,
  cancel,
  done,
}: {
  daymark: Daymark;
  items: TrackerItem[];
  snapshot: Operation[];
  cancel: () => void;
  done: () => void;
}) {
  const [{ count, changes, uncertain }] = useState(() => deletionPreview(items, snapshot));
  const mixedCategories = items.some((item) => item.value.category !== items[0].value.category);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const unavailable =
    items.length > MAX_ERASE_TRACKERS
      ? `Select up to ${MAX_ERASE_TRACKERS} trackers at a time.`
      : uncertain
        ? "Resolve the linked inventory totals before deleting."
        : daymark.account && !daymark.online
          ? "Connect to the internet to delete from this account."
          : daymark.account && daymark.sync.status === "auth"
            ? "Sign in and sync to delete from this account."
            : "";
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await daymark.eraseTrackers(
        items.map((item) => item.id),
        snapshot,
      );
      done();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };
  return (
    <Sheet
      title={items.length === 1 ? "Delete tracker?" : `Delete ${items.length} trackers?`}
      close={() => {
        if (!busy) cancel();
      }}
    >
      <div className="erase-review">
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              {item.value.name}
              {mixedCategories && (
                <span className="muted"> / {item.value.category || "Personal"}</span>
              )}
            </li>
          ))}
        </ul>
        <p>
          This deletes {items.length === 1 ? "the tracker" : "these trackers"}
          {count ? ` and ${count} ${count === 1 ? "entry" : "entries"}` : ""}{" "}
          {daymark.account ? "from your account" : "from this browser"}, including all notes, extra
          logs, and past edits.
        </p>
        {daymark.account && (
          <p>
            Other devices will delete their copies and any unsynced edits to these trackers when
            they next sync.
          </p>
        )}
        {changes.size > 0 && (
          <>
            <div>
              {[...changes].map(([id, change]) => (
                <p key={id}>{change}</p>
              ))}
            </div>
            <label className="check-label">
              <input
                type="checkbox"
                disabled={busy}
                checked={acknowledged}
                onChange={(event) => setAcknowledged(event.target.checked)}
              />
              I understand the stock counts will change.
            </label>
          </>
        )}
        <p className="muted">
          Saved backup files remain.{" "}
          {changes.size > 0
            ? "Archive to keep your stock counts unchanged."
            : "Archive to keep your history."}
        </p>
        <strong>This cannot be undone.</strong>
        <ErrorMessage text={unavailable || error} />
        <div className="tracker-actions">
          <button className="secondary" type="button" disabled={busy} onClick={cancel}>
            Cancel
          </button>
          <button
            className="primary delete-button"
            type="button"
            disabled={busy || Boolean(unavailable || error) || (changes.size > 0 && !acknowledged)}
            onClick={() => void remove()}
          >
            {busy ? "Deleting..." : "Delete permanently"}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
