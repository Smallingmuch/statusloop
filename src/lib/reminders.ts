// Turns the saved statuses into a list of local reminders and keeps the OS schedule in sync.
//  - Android app: @capacitor/local-notifications (survive app close and reboot; fire on time).
//  - Browser/PWA: only while the page is open (a closed tab cannot run timers; that is a web platform limit).
// StatusLoop only *reminds*. Posting to WhatsApp is always done by the person.
import { nextOccurrence } from "./time";
import type { Status } from "./types";

export interface PlannedReminder {
  /** Stable 31-bit integer id (Android notification ids are ints). */
  id: number;
  statusId: string;
  at: Date;
  title: string;
  body: string;
  /** In-app route opened when the notification is tapped. */
  url: string;
}

/** Max reminders scheduled per status, and overall (Android limits how many alarms an app may hold). */
export const MAX_PER_STATUS = 7;
export const MAX_TOTAL = 60;

export function hashId(statusId: string, index: number): number {
  let h = 2166136261;
  for (const c of `${statusId}#${index}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) & 0x7fffffff || 1;
}

const label = (s: Status) => {
  const c = s.caption?.trim();
  return c ? `“${c.length > 40 ? `${c.slice(0, 40)}…` : c}”` : `your ${s.media_type} status`;
};

/**
 * Future reminders for every active status: its next_due_at, then the same wall-clock time on each following
 * day, up to the days still to do. If someone forgets to confirm, they still get nudged each day.
 * Anything already due is skipped (the person was already notified, or the app shows it as "Due now").
 */
export function planReminders(statuses: Status[], now: Date, perStatus = MAX_PER_STATUS, total = MAX_TOTAL): PlannedReminder[] {
  const out: PlannedReminder[] = [];
  for (const s of statuses) {
    if (s.state !== "active" || !s.next_due_at) continue;
    const remaining = s.total_days - s.days_completed;
    let at = new Date(s.next_due_at);
    for (let i = 0; i < Math.min(remaining, perStatus); i++) {
      if (i > 0) at = nextOccurrence(s.timezone, s.reminder_time, at);
      if (at.getTime() <= now.getTime()) continue;
      out.push({
        id: hashId(s.id, i),
        statusId: s.id,
        at,
        title: "Time to repost your status",
        body: `Day ${Math.min(s.days_completed + i + 1, s.total_days)} of ${s.total_days}: ${label(s)}`,
        url: `/repost/${s.id}`,
      });
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, total);
}

export interface Scheduler {
  /** Cancels everything previously scheduled by this app and schedules exactly `items`. */
  replaceAll(items: PlannedReminder[]): Promise<void>;
}

/** Keeps `scheduler` equal to the plan for the store's current contents. Calls are serialised. */
export function createSync(
  getStatuses: () => Promise<Status[]>,
  scheduler: Scheduler,
  clock: () => Date = () => new Date(),
): () => Promise<void> {
  let chain: Promise<void> = Promise.resolve();
  return () => {
    chain = chain.then(async () => {
      try {
        await scheduler.replaceAll(planReminders(await getStatuses(), clock()));
      } catch (e) {
        console.warn("StatusLoop: could not update reminders", e);
      }
    });
    return chain;
  };
}

// ------------------------------------------------------------ native (Android)

export type NotifPermission = "granted" | "denied" | "prompt";

export function nativeScheduler(): Scheduler {
  return {
    async replaceAll(items) {
      const { LocalNotifications } = await import("@capacitor/local-notifications");
      const pending = await LocalNotifications.getPending();
      if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
      if (!items.length) return;
      await LocalNotifications.schedule({
        notifications: items.map((r) => ({
          id: r.id,
          title: r.title,
          body: r.body,
          schedule: { at: r.at, allowWhileIdle: true },
          channelId: "reminders",
          extra: { url: r.url, statusId: r.statusId },
        })),
      });
    },
  };
}

export async function nativePermission(request: boolean): Promise<NotifPermission> {
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const res = request ? await LocalNotifications.requestPermissions() : await LocalNotifications.checkPermissions();
  const d = res.display;
  return d === "granted" ? "granted" : d === "denied" ? "denied" : "prompt";
}

/** Android 8+ needs a channel; high importance so the reminder actually pops up. */
export async function ensureNativeChannel(): Promise<void> {
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  await LocalNotifications.createChannel({ id: "reminders", name: "Repost reminders", description: "Daily reminders to repost your status", importance: 5, visibility: 1, vibration: true });
}

// ------------------------------------------------------------ web (only while the page is open)

const MAX_TIMEOUT = 2 ** 31 - 1;

export function webScheduler(show: (r: PlannedReminder) => void | Promise<void>): Scheduler & { cancelAll(): void } {
  let timers: ReturnType<typeof setTimeout>[] = [];
  const cancelAll = () => { timers.forEach(clearTimeout); timers = []; };
  return {
    cancelAll,
    async replaceAll(items) {
      cancelAll();
      const now = Date.now();
      for (const r of items) {
        const wait = r.at.getTime() - now;
        if (wait > MAX_TIMEOUT) continue; // too far away; re-planned the next time the app syncs
        timers.push(setTimeout(() => void show(r), Math.max(0, wait)));
      }
    },
  };
}

/** Android Chrome forbids `new Notification()`; the service worker registration is the supported route. */
export async function showWebNotification(r: PlannedReminder): Promise<void> {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const reg = await navigator.serviceWorker?.getRegistration();
  const opts = { body: r.body, tag: `statusloop-${r.statusId}`, icon: "/icons/icon-192.png", data: { url: r.url }, requireInteraction: true };
  if (reg) await reg.showNotification(r.title, opts);
  else new Notification(r.title, opts);
}

export function webPermission(): NotifPermission | "unsupported" {
  if (typeof Notification === "undefined") return "unsupported";
  return Notification.permission === "default" ? "prompt" : Notification.permission;
}
