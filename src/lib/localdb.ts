// On-device storage. No server, no account.
//   - Small structured data (statuses, repost log)  -> localStorage, as one JSON document
//   - Image/video bytes                            -> IndexedDB (localStorage's ~5 MB limit can't hold media)
// Both are injected, so the store is unit-tested with in-memory fakes and with a fake IndexedDB.
import { applyConfirm } from "./confirm";
import { planResume, planTimezoneChange } from "./schedule";
import { nextOccurrence, parseTimeOfDay } from "./time";
import type { ConfirmResult, RepostLogEntry, Status } from "./types";
import { safeFileName, validateNewStatus, type NewStatusInput } from "./validate";

export const DATA_KEY = "statusloop.v1";

export type StoreErrorCode = "quota" | "not-found" | "invalid" | "storage";
export class StoreError extends Error {
  constructor(public readonly code: StoreErrorCode, message: string) {
    super(message);
    this.name = "StoreError";
  }
}

// ---------------------------------------------------------------- storage backends

export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
export interface BlobStore {
  put(key: string, blob: Blob): Promise<void>;
  get(key: string): Promise<Blob | null>;
  delete(key: string): Promise<void>;
}

export class MemoryKV implements KeyValue {
  readonly data = new Map<string, string>();
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
  removeItem(k: string) { this.data.delete(k); }
}

export class MemoryBlobStore implements BlobStore {
  readonly data = new Map<string, Blob>();
  async put(k: string, b: Blob) { this.data.set(k, b); }
  async get(k: string) { return this.data.get(k) ?? null; }
  async delete(k: string) { this.data.delete(k); }
}

/** Bytes are stored as ArrayBuffer + MIME type (more reliable across WebViews than storing Blob objects). */
export class IdbBlobStore implements BlobStore {
  private dbPromise?: Promise<IDBDatabase>;
  constructor(private readonly factory: IDBFactory = indexedDB, private readonly dbName = "statusloop-media") {}

  private open(): Promise<IDBDatabase> {
    this.dbPromise ??= new Promise((resolve, reject) => {
      const req = this.factory.open(this.dbName, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("media");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error("The media database is blocked by another tab."));
    });
    return this.dbPromise;
  }

  private async run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction("media", mode);
      const req = fn(tx.objectStore("media"));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error ?? req.error);
      tx.onabort = () => reject(tx.error ?? req.error);
    });
  }

  async put(key: string, blob: Blob) {
    const buf = await blob.arrayBuffer();
    try {
      await this.run("readwrite", (s) => s.put({ buf, type: blob.type }, key));
    } catch (e) {
      if ((e as { name?: string })?.name === "QuotaExceededError") throw new StoreError("quota", "Not enough storage space on this device for that file.");
      throw e;
    }
  }
  async get(key: string) {
    const rec = (await this.run("readonly", (s) => s.get(key))) as { buf: ArrayBuffer; type: string } | undefined;
    return rec ? new Blob([rec.buf], { type: rec.type }) : null;
  }
  async delete(key: string) {
    await this.run("readwrite", (s) => s.delete(key));
  }
}

// ---------------------------------------------------------------- persisted shape

interface Persisted {
  version: 1;
  statuses: Status[];
  log: RepostLogEntry[];
}
const empty = (): Persisted => ({ version: 1, statuses: [], log: [] });

const isStatus = (x: unknown): x is Status => {
  const s = x as Partial<Status> | null;
  return !!s && typeof s === "object" && typeof s.id === "string" &&
    (s.media_type === "image" || s.media_type === "video" || s.media_type === "text") &&
    typeof s.total_days === "number" && typeof s.days_completed === "number" &&
    typeof s.reminder_time === "string" && typeof s.timezone === "string" &&
    (s.state === "active" || s.state === "paused" || s.state === "completed") &&
    (s.next_due_at === null || typeof s.next_due_at === "string");
};
const isLog = (x: unknown): x is RepostLogEntry => {
  const l = x as Partial<RepostLogEntry> | null;
  return !!l && typeof l.id === "string" && typeof l.status_id === "string" && typeof l.posted_at === "string";
};

export interface CreateInput {
  mediaType: NewStatusInput["mediaType"];
  file: Blob | null;
  fileName?: string;
  caption: string;
  totalDays: number;
  /** "HH:MM" */
  reminderTime: string;
  timezone: string;
}

// ---------------------------------------------------------------- the store

export class StatusStore {
  /** Set when unreadable data was found and a backup copy was kept under this localStorage key. */
  recoveredFrom: string | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly kv: KeyValue,
    private readonly blobs: BlobStore,
    private readonly clock: () => Date = () => new Date(),
    private readonly newId: () => string = () => crypto.randomUUID(),
  ) {}

  /** Called after every change (create/update/delete/confirm). Returns an unsubscribe function. */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    for (const l of [...this.listeners]) {
      try { l(); } catch { /* a bad listener must not break a save */ }
    }
  }

  private read(): Persisted {
    const raw = this.kv.getItem(DATA_KEY);
    if (raw === null) return empty();
    try {
      const data = JSON.parse(raw) as Partial<Persisted> | null;
      if (!data || typeof data !== "object" || data.version !== 1 || !Array.isArray(data.statuses)) throw new Error("unrecognised shape");
      return { version: 1, statuses: data.statuses.filter(isStatus), log: Array.isArray(data.log) ? data.log.filter(isLog) : [] };
    } catch {
      // Never silently destroy someone's data: keep the unreadable copy, then start clean.
      const backup = `${DATA_KEY}.corrupt-${this.clock().getTime()}`;
      try {
        this.kv.setItem(backup, raw);
        this.recoveredFrom = backup;
        this.kv.setItem(DATA_KEY, JSON.stringify(empty()));
      } catch { /* storage full or unavailable: still return an empty, usable state */ }
      return empty();
    }
  }

  private write(p: Persisted) {
    try {
      this.kv.setItem(DATA_KEY, JSON.stringify(p));
    } catch (e) {
      const quota = (e as { name?: string })?.name === "QuotaExceededError";
      throw new StoreError(quota ? "quota" : "storage", quota ? "Storage is full. Delete some statuses and try again." : "Couldn't save to this device's storage.");
    }
  }

  /** Synchronous read-modify-write (no awaits in between, so concurrent actions can't interleave). */
  private mutate<T>(fn: (p: Persisted) => T): T {
    const p = this.read();
    const out = fn(p);
    this.write(p);
    this.emit();
    return out;
  }

  private find(p: Persisted, id: string): Status {
    const s = p.statuses.find((x) => x.id === id);
    if (!s) throw new StoreError("not-found", "That status no longer exists.");
    return s;
  }

  private replace(p: Persisted, next: Status) {
    p.statuses = p.statuses.map((x) => (x.id === next.id ? next : x));
    return next;
  }

  // ---- reads
  async list(): Promise<Status[]> { return this.read().statuses; }
  async get(id: string): Promise<Status | null> { return this.read().statuses.find((s) => s.id === id) ?? null; }
  async log(statusId?: string): Promise<RepostLogEntry[]> {
    const l = this.read().log;
    return statusId ? l.filter((e) => e.status_id === statusId) : l;
  }
  async media(path: string): Promise<Blob | null> { return this.blobs.get(path); }

  // ---- writes
  async create(input: CreateInput): Promise<Status> {
    const file = input.mediaType === "text" ? null : input.file;
    const meta = file ? { name: input.fileName ?? (file as File).name ?? "file", type: file.type, size: file.size } : null;
    const errors = validateNewStatus({ mediaType: input.mediaType, file: meta, caption: input.caption, totalDays: input.totalDays, reminderTime: input.reminderTime, timezone: input.timezone });
    const firstError = Object.values(errors)[0];
    if (firstError) throw new StoreError("invalid", firstError);

    const t = parseTimeOfDay(input.reminderTime)!;
    const reminderTime = `${String(t.h).padStart(2, "0")}:${String(t.m).padStart(2, "0")}`;
    const now = this.clock();
    const id = this.newId();
    const mediaPath = file && meta ? `${id}/${safeFileName(meta.name)}` : null;

    if (file && mediaPath) await this.blobs.put(mediaPath, file);

    const status: Status = {
      id,
      media_type: input.mediaType,
      media_path: mediaPath,
      media_mime: file?.type || null,
      caption: input.caption.trim() || null,
      total_days: input.totalDays,
      days_completed: 0,
      reminder_time: reminderTime,
      timezone: input.timezone,
      next_due_at: nextOccurrence(input.timezone, reminderTime, now).toISOString(),
      state: "active",
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    };
    try {
      this.mutate((p) => { p.statuses.push(status); });
    } catch (e) {
      if (mediaPath) await this.blobs.delete(mediaPath).catch(() => undefined); // don't orphan the bytes
      throw e;
    }
    return status;
  }

  async pause(id: string): Promise<Status> {
    return this.mutate((p) => {
      const s = this.find(p, id);
      return s.state === "completed" ? s : this.replace(p, { ...s, state: "paused", updated_at: this.clock().toISOString() });
    });
  }

  /** Resume schedules the next reminder time after *now* (no backlog of missed reminders). */
  async resume(id: string): Promise<Status> {
    return this.mutate((p) => {
      const s = this.find(p, id);
      if (s.state !== "paused") return s;
      const now = this.clock();
      return this.replace(p, { ...s, ...planResume(s, now), updated_at: now.toISOString() });
    });
  }

  async applyTimezone(id: string, timezone: string): Promise<Status> {
    return this.mutate((p) => {
      const s = this.find(p, id);
      const now = this.clock();
      const patch = planTimezoneChange(s, timezone, now);
      return patch ? this.replace(p, { ...s, ...patch, updated_at: now.toISOString() }) : s;
    });
  }

  async delete(id: string): Promise<void> {
    const mediaPath = this.mutate((p) => {
      const s = this.find(p, id);
      p.statuses = p.statuses.filter((x) => x.id !== id);
      p.log = p.log.filter((l) => l.status_id !== id);
      return s.media_path;
    });
    if (mediaPath) await this.blobs.delete(mediaPath).catch(() => undefined);
  }

  /** "Yes, I posted it": log + days_completed + 1 + next_due_at + complete on the last day, in one step. */
  async confirm(id: string): Promise<ConfirmResult> {
    return this.mutate((p) => {
      const now = this.clock();
      const result = applyConfirm(this.find(p, id), now);
      if (result.logged) {
        this.replace(p, result.status);
        p.log.push({ id: this.newId(), status_id: id, posted_at: now.toISOString() });
      }
      return result;
    });
  }
}
