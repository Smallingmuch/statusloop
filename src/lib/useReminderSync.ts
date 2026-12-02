import { useEffect } from "react";
import { isNative } from "./platform";
import { createSync, ensureNativeChannel, nativePermission, nativeScheduler, showWebNotification, webPermission, webScheduler } from "./reminders";
import { getStore } from "./statuses";

/**
 * Keeps the OS/browser reminder schedule equal to the saved statuses: on launch, whenever the app returns to
 * the foreground, and after every change to the store. Only schedules if notification permission is granted.
 */
export function useReminderSync() {
  useEffect(() => {
    const store = getStore();
    const native = isNative();
    const scheduler = native ? nativeScheduler() : webScheduler((r) => showWebNotification(r));
    const run = createSync(async () => {
      const perm = native ? await nativePermission(false) : webPermission();
      if (perm !== "granted") { if (!native) (scheduler as ReturnType<typeof webScheduler>).cancelAll(); return []; }
      return store.list();
    }, scheduler);
    if (native) void ensureNativeChannel().catch(() => undefined);
    void run();
    const off = store.subscribe(() => void run());
    const onVisible = () => { if (document.visibilityState === "visible") void run(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("statusloop:permission", onVisible);
    return () => { off(); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("statusloop:permission", onVisible); };
  }, []);
}
