import { type DBSchema, type IDBPDatabase, type IDBPTransaction, openDB } from "idb";
import { type Erasure, trackerDigest, trackerIds, trackerOwner } from "../shared/erasure";
import { canonical, type Kind, type Operation, operation, type Value } from "../shared/model";
import { validateOperation } from "../shared/validation";
import { type Backup, causalOrder, createBackup, validateBackup } from "./backup";

export type { Backup } from "./backup";

export const LOCAL_WORKSPACE_ID = "local-workspace";
export const BACKUP_REMINDER_INTERVAL = 24 * 60 * 60 * 1000;
const RECOVERY_KEYS = Object.freeze({
  checkedAt: "backup-checked-at",
  operationCount: "backup-operation-count",
  remindAfter: "backup-remind-after",
});
export interface Recovery {
  checkedAt: number;
  operationCount: number;
  remindAfter: number;
  available: boolean;
}

interface Stored {
  id: string;
  operation: Operation;
  pending: boolean;
}
interface Schema extends DBSchema {
  operations: { key: string; value: Stored };
  meta: { key: string; value: number };
}
export interface LocalChange {
  kind: Kind;
  key: string;
  value: Value;
  parents: string[];
}
export interface RemoteOperation {
  seq: number;
  operation: Operation;
}
const STORAGE_PREFIX = "daymark-v2-";
const LEGACY_STORAGE_PREFIX = "daymark-v1-";
const ERASED = "erased/";
const DELETED = "This history contains a permanently deleted tracker and cannot be restored here.";
const CHANGED = "History changed. Review the selection again.";
const noRemovals = () => false;
type Transaction = IDBPTransaction<Schema, ("operations" | "meta")[], "readwrite">;

function checkEvents(operations: Operation[], selected?: Set<string>) {
  const events = new Map<string, string>();
  for (const op of operations) {
    if (op.kind !== "event") continue;
    const id = trackerOwner(op) as string;
    const old = events.get(op.key);
    if (old && old !== id && (!selected || selected.has(old) || selected.has(id)))
      throw new Error("An extra log belongs to multiple trackers. Review its history first.");
    events.set(op.key, id);
  }
}

// Pending legacy events could change owners. Keep surviving edits without invalid parents
async function purge(tx: Transaction, rows: Stored[], removed: (op: Operation) => boolean) {
  const store = tx.objectStore("operations");
  const deleted = new Set(rows.filter((row) => removed(row.operation)).map((row) => row.id));
  if (!deleted.size) return rows;
  for (const id of deleted) await store.delete(id);
  const survivors = rows.filter((row) => !deleted.has(row.id));
  for (const row of survivors) {
    if (!row.pending || row.operation.kind !== "event") continue;
    const parents = row.operation.parents.filter((id) => !deleted.has(id));
    if (parents.length === row.operation.parents.length) continue;
    row.operation = { ...row.operation, parents };
    await store.put(row);
  }
  return survivors;
}

export class Store {
  private importingLegacy?: Promise<void>;
  private listeners = new Set<() => void>();
  private channel?: BroadcastChannel;
  constructor(
    readonly accountId: string,
    private db: IDBPDatabase<Schema>,
    private legacy?: IDBPDatabase<Schema>,
  ) {
    if (typeof window !== "undefined" && typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(`daymark-${accountId}`);
      this.channel.onmessage = () => this.notify(false);
    }
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private notify(broadcast = true) {
    for (const fn of this.listeners) fn();
    if (broadcast) this.channel?.postMessage({ changed: true });
  }
  private async transaction<T>(run: (tx: Transaction) => Promise<T>, db = this.db): Promise<T> {
    const tx = db.transaction(["operations", "meta"], "readwrite");
    try {
      const result = await run(tx);
      await tx.done;
      return result;
    } catch (error) {
      try {
        tx.abort();
      } catch {}
      await tx.done.catch(() => {});
      throw error;
    }
  }
  private async removed(tx: Transaction) {
    const keys = new Set(
      await tx.objectStore("meta").getAllKeys(IDBKeyRange.bound(ERASED, `${ERASED}\uffff`)),
    );
    const cache = new Map<string, boolean>();
    if (!keys.size) return noRemovals;
    return (op: Operation) => {
      const id = trackerOwner(op);
      if (!id) return false;
      if (!cache.has(id)) cache.set(id, keys.has(ERASED + trackerDigest(this.accountId, id)));
      return cache.get(id) === true;
    };
  }
  private async applyErasure(tx: Transaction, digests: string[]) {
    const meta = tx.objectStore("meta");
    for (const digest of digests) await meta.put(1, ERASED + digest);
    for (const key of Object.values(RECOVERY_KEYS)) await meta.delete(key);
    await purge(tx, await tx.objectStore("operations").getAll(), await this.removed(tx));
  }
  private async review(tx: Transaction, ids: string[], snapshot: Operation[]) {
    const rows = await tx.objectStore("operations").getAll();
    if (rows.length !== snapshot.length || rows.some((row, i) => row.id !== snapshot[i].id))
      throw new Error(CHANGED);
    const trackers = new Set(snapshot.filter((op) => op.kind === "tracker").map((op) => op.key));
    if (!ids.every((id) => trackers.has(id))) throw new Error(CHANGED);
    checkEvents(snapshot, new Set(ids));
    if (this.accountId !== LOCAL_WORKSPACE_ID && rows.some((row) => row.pending))
      throw new Error("Sync your changes before deleting trackers.");
    return (await tx.objectStore("meta").get("cursor")) ?? 0;
  }
  async reviewCursor(ids: string[], snapshot: Operation[]) {
    await this.importLegacy();
    return this.transaction((tx) => this.review(tx, trackerIds(ids), snapshot));
  }
  async eraseLocal(ids: string[], snapshot: Operation[]) {
    if (this.accountId !== LOCAL_WORKSPACE_ID)
      throw new Error("Sign in and sync to delete account history.");
    await this.importLegacy();
    await this.transaction(async (tx) => {
      await this.review(tx, trackerIds(ids), snapshot);
      await this.applyErasure(
        tx,
        ids.map((id) => trackerDigest(this.accountId, id)),
      );
    });
    this.notify();
    await this.importLegacy();
  }
  private async importLegacy(): Promise<void> {
    if (!this.legacy) return;
    if (this.importingLegacy) return this.importingLegacy;
    this.importingLegacy = (async () => {
      const source = await this.legacy?.getAll("operations");
      if (!source?.length) return;
      const removed = await this.transaction(async (tx) => {
        const removed = await this.removed(tx);
        const store = tx.objectStore("operations");
        const rows = source.map((row) => ({ ...row, operation: validateOperation(row.operation) }));
        const deleted = new Set(rows.filter((row) => removed(row.operation)).map((row) => row.id));
        const legacyIds = new Set(rows.map((row) => row.id));
        for (const row of rows) {
          if (deleted.has(row.id)) continue;
          if (removed !== noRemovals && row.pending && row.operation.kind === "event") {
            const parents = [];
            for (const id of row.operation.parents) {
              if (!deleted.has(id) && (legacyIds.has(id) || (await store.getKey(id))))
                parents.push(id);
            }
            row.operation.parents = parents;
          }
          const existing = await store.get(row.id);
          if (existing && canonical(existing.operation) !== canonical(row.operation))
            throw new Error(
              "Operation ID collision in older browser storage. Export backups before clearing storage.",
            );
          if (!existing) await store.put(row);
        }
        return deleted.size ? removed : undefined;
      });
      if (removed)
        await this.transaction(async (tx) => {
          await purge(tx, await tx.objectStore("operations").getAll(), removed);
        }, this.legacy);
    })();
    try {
      await this.importingLegacy;
    } finally {
      this.importingLegacy = undefined;
    }
  }
  private async rows() {
    await this.importLegacy();
    return this.transaction(async (tx) =>
      purge(tx, await tx.objectStore("operations").getAll(), await this.removed(tx)),
    );
  }
  async list(): Promise<Operation[]> {
    return (await this.rows()).map((row) => row.operation);
  }
  async pending(): Promise<Operation[]> {
    return causalOrder(
      (await this.rows()).filter((row) => row.pending).map((row) => row.operation),
    );
  }
  async cursor(): Promise<number> {
    return (await this.db.get("meta", "cursor")) ?? 0;
  }
  async hasErased(ids: string[]) {
    const meta = this.db.transaction("meta").store;
    const results = await Promise.all(
      ids.map((id) => meta.get(ERASED + trackerDigest(this.accountId, id))),
    );
    return results.every(Boolean);
  }
  async write(
    kind: Kind,
    key: string,
    value: Value,
    observedParents?: string[],
  ): Promise<Operation> {
    const op = await this.transaction(async (tx) => {
      const store = tx.objectStore("operations");
      const rows = await store.getAll();
      const op = validateOperation({
        ...operation(
          rows.map((row) => row.operation),
          kind,
          key,
          value,
        ),
        ...(observedParents ? { parents: observedParents } : {}),
      });
      if ((await this.removed(tx))(op)) throw new Error(DELETED);
      if (op.kind === "event")
        checkEvents([
          ...rows.filter((row) => row.operation.key === op.key).map((row) => row.operation),
          op,
        ]);
      await store.put({ id: op.id, operation: op, pending: true });
      return op;
    });
    this.notify();
    return op;
  }
  async writeBatch(changes: LocalChange[]): Promise<Operation[]> {
    const createdAt = new Date().toISOString();
    const operations = changes.map((change) =>
      validateOperation({
        id: crypto.randomUUID(),
        kind: change.kind,
        key: change.key,
        value: change.value,
        parents: change.parents,
        createdAt,
      }),
    );
    if (!operations.length) return [];
    await this.transaction(async (tx) => {
      if (operations.some(await this.removed(tx))) throw new Error(DELETED);
      const store = tx.objectStore("operations");
      if (operations.some((op) => op.kind === "event"))
        checkEvents([...(await store.getAll()).map((row) => row.operation), ...operations]);
      for (const op of operations) await store.put({ id: op.id, operation: op, pending: true });
    });
    this.notify();
    return operations;
  }
  async acknowledge(ids: string[]): Promise<void> {
    const tx = this.db.transaction("operations", "readwrite");
    for (const id of ids) {
      const row = await tx.store.get(id);
      if (row) await tx.store.put({ ...row, pending: false });
    }
    await tx.done;
    this.notify();
  }
  async mergeRemote(
    rows: RemoteOperation[],
    cursor: number,
    erasures: Erasure[] = [],
  ): Promise<void> {
    const validated = rows.map((row) => ({
      seq: row.seq,
      operation: validateOperation(row.operation),
    }));
    if (
      !Number.isSafeInteger(cursor) ||
      cursor < 0 ||
      !Array.isArray(erasures) ||
      erasures.some((e) => typeof e.digest !== "string" || !/^[a-f0-9]{64}$/.test(e.digest)) ||
      [...validated, ...erasures].some(
        (row) => !Number.isSafeInteger(row.seq) || row.seq < 1 || row.seq > cursor,
      )
    )
      throw new Error("Invalid sync page");
    await this.transaction(async (tx) => {
      const previousCursor = (await tx.objectStore("meta").get("cursor")) ?? 0;
      if (cursor < previousCursor) throw new Error("Sync cursor moved backwards");
      if (erasures.length)
        await this.applyErasure(
          tx,
          erasures.map((e) => e.digest),
        );
      const removed = await this.removed(tx);
      for (const row of validated) {
        if (removed(row.operation)) throw new Error(DELETED);
        const old = await tx.objectStore("operations").get(row.operation.id);
        if (old && canonical(old.operation) !== canonical(row.operation))
          throw new Error("Operation ID collision");
        await tx
          .objectStore("operations")
          .put({ id: row.operation.id, operation: row.operation, pending: false });
      }
      await tx.objectStore("meta").put(cursor, "cursor");
    });
    this.notify();
    if (erasures.length) await this.importLegacy();
  }
  async backup(): Promise<Backup> {
    return createBackup(this.accountId, await this.list());
  }
  async recovery(): Promise<Recovery> {
    let completion: Promise<void> | undefined;
    try {
      const tx = this.db.transaction("meta");
      completion = tx.done;
      const [checkedAt, operationCount, remindAfter] = await Promise.all(
        Object.values(RECOVERY_KEYS).map((key) => tx.store.get(key)),
      );
      await tx.done;
      return {
        checkedAt: checkedAt ?? 0,
        operationCount: operationCount ?? 0,
        remindAfter: remindAfter ?? 0,
        available: true,
      };
    } catch {
      await completion?.catch(() => {});
      return { checkedAt: 0, operationCount: 0, remindAfter: 0, available: false };
    }
  }
  async postponeBackup(now = Date.now()): Promise<void> {
    await this.db.put("meta", now + BACKUP_REMINDER_INTERVAL, RECOVERY_KEYS.remindAfter);
    this.notify();
  }
  async checkBackup(
    input: unknown,
  ): Promise<{ missing: number; total: number; recorded: boolean }> {
    const backup = await validateBackup(input);
    if (backup.accountId !== this.accountId)
      throw new Error("This backup belongs to another workspace. Open that workspace to check it.");
    await this.importLegacy();
    const byId = new Map(backup.operations.map((op) => [op.id, canonical(op)]));
    const tx = this.db.transaction(["operations", "meta"], "readwrite");
    let total = 0;
    let missing = 0;
    let recorded = false;
    try {
      if (backup.operations.some(await this.removed(tx))) throw new Error(DELETED);
      const rows = await tx.objectStore("operations").getAll();
      total = rows.length;
      for (const row of rows) {
        const saved = byId.get(row.id);
        if (saved && saved !== canonical(row.operation))
          throw new Error("Conflicting operation ID in backup");
        if (!saved) missing++;
      }
      if (!missing && total) {
        const meta = tx.objectStore("meta");
        try {
          await meta.put(Date.now(), RECOVERY_KEYS.checkedAt);
          await meta.put(total, RECOVERY_KEYS.operationCount);
          await meta.put(0, RECOVERY_KEYS.remindAfter);
          recorded = true;
        } catch {
          try {
            tx.abort();
          } catch {}
          await tx.done.catch(() => {});
          return { missing, total, recorded: false };
        }
      }
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {}
      await tx.done.catch(() => {});
      throw error;
    }
    this.notify();
    return { missing, total, recorded };
  }
  async importBackup(
    input: unknown,
    options: { allowDifferentWorkspace?: boolean } = {},
  ): Promise<number> {
    const backup = await validateBackup(input);
    if (backup.accountId !== this.accountId && options.allowDifferentWorkspace !== true)
      throw new Error("This backup belongs to another workspace or uses an unsupported format");
    const imported = backup.operations;
    const added = await this.transaction(async (tx) => {
      if (imported.some(await this.removed(tx))) throw new Error(DELETED);
      const store = tx.objectStore("operations");
      const existing = await store.getAll();
      let added = 0;
      const existingIds = new Set(existing.map((row) => row.id));
      const byId = new Map(existing.map((row) => [row.id, row]));
      for (const op of imported) {
        const previous = byId.get(op.id);
        if (previous && canonical(previous.operation) !== canonical(op))
          throw new Error("Conflicting operation ID in backup");
        if (!previous) {
          byId.set(op.id, { id: op.id, operation: op, pending: true });
          added++;
        }
      }
      const operations = [...byId.values()].map((row) => row.operation);
      checkEvents(operations);
      causalOrder(operations, new Set(byId.keys()));
      for (const row of byId.values()) if (!existingIds.has(row.id)) await store.put(row);
      return added;
    });
    this.notify();
    return added;
  }
  close(): void {
    this.channel?.close();
    this.db.close();
    this.legacy?.close();
    this.listeners.clear();
  }
}

function openDatabase(name: string): Promise<IDBPDatabase<Schema>> {
  return openDB<Schema>(name, 1, {
    upgrade(database) {
      database.createObjectStore("operations", { keyPath: "id" });
      database.createObjectStore("meta");
    },
  });
}
export async function openStore(accountId: string): Promise<Store> {
  const legacy = await openDatabase(`${LEGACY_STORAGE_PREFIX}${accountId}`);
  try {
    const db = await openDatabase(`${STORAGE_PREFIX}${accountId}`);
    return new Store(accountId, db, legacy);
  } catch (error) {
    legacy.close();
    throw error;
  }
}
