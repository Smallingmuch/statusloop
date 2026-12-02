// App-facing API over the on-device store. The pages call these; nothing here talks to a server.
import { IdbBlobStore, MemoryKV, StatusStore, StoreError, type KeyValue } from "./localdb";
import type { ConfirmResult, Status } from "./types";
import type { NewStatusInput } from "./validate";

/** localStorage if it works (it throws in some private modes), otherwise memory for this session only. */
function pickKeyValue(): { kv: KeyValue; persistent: boolean } {
  try {
    const probe = "statusloop.probe";
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
    return { kv: localStorage, persistent: true };
  } catch {
    return { kv: new MemoryKV(), persistent: false };
  }
}

let current: { store: StatusStore; persistent: boolean } | null = null;

export function getStore(): StatusStore {
  if (!current) {
    const { kv, persistent } = pickKeyValue();
    current = { store: new StatusStore(kv, new IdbBlobStore()), persistent };
  }
  return current.store;
}
/** False when the browser blocks localStorage: data will be lost when the tab closes. */
export function isStoragePersistent(): boolean {
  getStore();
  return current!.persistent;
}
/** Test hook: swap in a store built on fakes. */
export function setStoreForTests(store: StatusStore | null, persistent = true) {
  current = store ? { store, persistent } : null;
}

/** Ask the browser not to evict our data under storage pressure. Best effort; ignored where unsupported. */
export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

export interface CreateStatusArgs extends NewStatusInput {
  fileBlob: File | null;
}

export async function createStatus(args: CreateStatusArgs): Promise<Status> {
  const status = await getStore().create({
    mediaType: args.mediaType,
    file: args.fileBlob,
    fileName: args.fileBlob?.name,
    caption: args.caption,
    totalDays: args.totalDays,
    reminderTime: args.reminderTime,
    timezone: args.timezone,
  });
  void requestPersistence();
  return status;
}

export const listStatuses = () => getStore().list();
export const getStatus = (id: string) => getStore().get(id);
export const confirmRepost = (id: string): Promise<ConfirmResult> => getStore().confirm(id);
export const pauseStatus = (id: string) => getStore().pause(id);
export const resumeStatus = (s: Status) => getStore().resume(s.id);
export const applyTimezone = (s: Status, tz: string) => getStore().applyTimezone(s.id, tz);
export const deleteStatus = (s: Status) => getStore().delete(s.id);

export async function downloadMedia(path: string): Promise<Blob> {
  const blob = await getStore().media(path);
  if (!blob) throw new StoreError("not-found", "The saved media for this status is missing from this device.");
  return blob;
}

/** Object URLs for thumbnails. The caller must revoke them (see revokeUrls) when done. */
export async function getMediaUrls(paths: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const path of new Set(paths)) {
    const blob = await getStore().media(path).catch(() => null);
    if (blob) out[path] = URL.createObjectURL(blob);
  }
  return out;
}
export function revokeUrls(urls: Record<string, string>) {
  Object.values(urls).forEach((u) => URL.revokeObjectURL(u));
}
