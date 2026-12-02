import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { DATA_KEY, IdbBlobStore, MemoryBlobStore, MemoryKV, StatusStore, StoreError, type CreateInput } from "./localdb";

let now = new Date("2026-11-23T08:00:00Z");
let n = 0;
let kv: MemoryKV;
let blobs: MemoryBlobStore;
let store: StatusStore;

const mkStore = (k = kv, b: MemoryBlobStore | IdbBlobStore = blobs) =>
  new StatusStore(k, b, () => now, () => `id${++n}`);

const text = (o: Partial<CreateInput> = {}): CreateInput => ({
  mediaType: "text", file: null, caption: "hello", totalDays: 3, reminderTime: "09:00", timezone: "UTC", ...o,
});

beforeEach(() => {
  now = new Date("2026-11-23T08:00:00Z");
  n = 0;
  kv = new MemoryKV();
  blobs = new MemoryBlobStore();
  store = mkStore();
});

describe("StatusStore", () => {
  it("creates a text status with next_due_at in its time zone and persists it", async () => {
    const s = await store.create(text());
    expect(s).toMatchObject({ id: "id1", state: "active", days_completed: 0, next_due_at: "2026-11-23T09:00:00.000Z", media_path: null });
    expect((await mkStore().list()).length).toBe(1); // survives a "reload"
  });

  it("stores media bytes separately from the JSON", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "My Pic.png", { type: "image/png" });
    const s = await store.create(text({ mediaType: "image", file, fileName: file.name }));
    expect(s.media_path).toMatch(/^id1\//);
    expect(s.media_mime).toBe("image/png");
    expect(blobs.data.size).toBe(1);
    expect(kv.getItem(DATA_KEY)).not.toContain("AQID");
  });

  it("rejects invalid input without writing anything", async () => {
    await expect(store.create(text({ totalDays: 99 }))).rejects.toMatchObject({ code: "invalid" });
    await expect(store.create(text({ mediaType: "image", file: null }))).rejects.toBeInstanceOf(StoreError);
    expect(await store.list()).toEqual([]);
  });

  it("confirm: logs, advances, completes, and is idempotent", async () => {
    const s = await store.create(text({ totalDays: 2 }));
    now = new Date("2026-11-23T09:01:00Z");
    expect((await store.confirm(s.id)).logged).toBe(true);
    expect((await store.confirm(s.id)).logged).toBe(false);
    now = new Date("2026-11-24T09:01:00Z");
    const done = await store.confirm(s.id);
    expect(done.status).toMatchObject({ state: "completed", days_completed: 2, next_due_at: null });
    expect(await store.log(s.id)).toHaveLength(2);
  });

  it("pause blocks confirm; resume schedules a future slot", async () => {
    const s = await store.create(text());
    await store.pause(s.id);
    now = new Date("2026-11-25T10:00:00Z");
    await expect(store.confirm(s.id)).rejects.toThrow(/paused/);
    const r = await store.resume(s.id);
    expect(r.state).toBe("active");
    expect(Date.parse(r.next_due_at!)).toBeGreaterThan(now.getTime());
  });

  it("delete removes the status, its log and its media", async () => {
    const file = new File(["x"], "a.png", { type: "image/png" });
    const s = await store.create(text({ mediaType: "image", file, fileName: "a.png", totalDays: 1 }));
    now = new Date("2026-11-23T09:01:00Z");
    await store.confirm(s.id);
    await store.delete(s.id);
    expect(await store.list()).toEqual([]);
    expect(await store.log()).toEqual([]);
    expect(blobs.data.size).toBe(0);
    await expect(store.delete(s.id)).rejects.toMatchObject({ code: "not-found" });
  });

  it("applyTimezone reschedules to the new zone", async () => {
    const s = await store.create(text());
    now = new Date("2026-11-23T07:30:00Z"); // 09:00 Lagos (08:00Z) is still ahead
    const r = await store.applyTimezone(s.id, "Africa/Lagos");
    expect(r.timezone).toBe("Africa/Lagos");
    expect(r.next_due_at).toBe("2026-11-23T08:00:00.000Z");
  });

  it("notifies subscribers on change and survives a throwing listener", async () => {
    let calls = 0;
    store.subscribe(() => { throw new Error("boom"); });
    const off = store.subscribe(() => { calls++; });
    await store.create(text());
    expect(calls).toBe(1);
    off();
    await store.create(text());
    expect(calls).toBe(1);
  });

  it("keeps a backup of corrupt data instead of destroying it", async () => {
    kv.setItem(DATA_KEY, "{not json");
    expect(await store.list()).toEqual([]);
    expect(store.recoveredFrom).toBeTruthy();
    expect(kv.getItem(store.recoveredFrom!)).toBe("{not json");
    await store.create(text()); // usable afterwards
    expect(await store.list()).toHaveLength(1);
  });

  it("drops malformed entries but keeps good ones", async () => {
    const good = await store.create(text());
    const doc = JSON.parse(kv.getItem(DATA_KEY)!);
    doc.statuses.push({ id: "bad" });
    kv.setItem(DATA_KEY, JSON.stringify(doc));
    expect((await store.list()).map((s) => s.id)).toEqual([good.id]);
  });

  it("quota error on save surfaces as StoreError and doesn't orphan media", async () => {
    const file = new File(["x"], "a.png", { type: "image/png" });
    const full: MemoryKV = Object.assign(new MemoryKV(), {
      setItem() { throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); },
    });
    const s2 = mkStore(full);
    await expect(s2.create(text({ mediaType: "image", file, fileName: "a.png" }))).rejects.toMatchObject({ code: "quota" });
    expect(blobs.data.size).toBe(0);
  });
});

describe("IdbBlobStore (fake-indexeddb)", () => {
  it("round-trips bytes and type, and deletes", async () => {
    const idb = new IdbBlobStore(indexedDB, `t-${Math.random()}`);
    await idb.put("k", new Blob([new Uint8Array([9, 8, 7])], { type: "video/mp4" }));
    const got = await idb.get("k");
    expect(got?.type).toBe("video/mp4");
    expect(new Uint8Array(await got!.arrayBuffer())).toEqual(new Uint8Array([9, 8, 7]));
    await idb.delete("k");
    expect(await idb.get("k")).toBeNull();
  });

  it("works end to end under StatusStore", async () => {
    const idb = new IdbBlobStore(indexedDB, `t-${Math.random()}`);
    const s = mkStore(kv, idb);
    const file = new File([new Uint8Array([5, 5])], "p.png", { type: "image/png" });
    const created = await s.create(text({ mediaType: "image", file, fileName: "p.png" }));
    expect((await s.media(created.media_path!))?.size).toBe(2);
  });
});
