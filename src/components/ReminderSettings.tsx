import { useEffect, useState } from "react";
import { isNative } from "../lib/platform";
import { nativePermission, showWebNotification, webPermission, type NotifPermission } from "../lib/reminders";

type P = NotifPermission | "unsupported";

export default function ReminderSettings() {
  const native = isNative();
  const [perm, setPerm] = useState<P | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    void (native ? nativePermission(false) : Promise.resolve(webPermission())).then(setPerm).catch(() => setPerm("unsupported"));
  }, [native]);

  async function enable() {
    setMsg(null);
    try {
      const next: P = native ? await nativePermission(true) : ((await Notification.requestPermission()) === "default" ? "prompt" : (Notification.permission as P));
      setPerm(next);
      window.dispatchEvent(new Event("statusloop:permission"));
      if (next === "denied") setMsg("Notifications are blocked. Turn them on in your device's app settings for StatusLoop.");
    } catch {
      setMsg("Couldn't ask for notification permission.");
    }
  }

  async function test() {
    setMsg(null);
    try {
      if (native) {
        const { LocalNotifications } = await import("@capacitor/local-notifications");
        await LocalNotifications.schedule({ notifications: [{ id: 1, title: "StatusLoop test", body: "Reminders are working.", schedule: { at: new Date(Date.now() + 3000), allowWhileIdle: true }, channelId: "reminders", extra: { url: "/" } }] });
        setMsg("Test reminder will arrive in a few seconds.");
      } else {
        await showWebNotification({ id: 0, statusId: "test", at: new Date(), title: "StatusLoop test", body: "Reminders are working.", url: "/" });
        setMsg("Test notification sent.");
      }
    } catch {
      setMsg("Couldn't send a test notification.");
    }
  }

  if (perm === null) return null;
  return (
    <section className="card stack" aria-label="Reminders">
      {perm === "granted" ? (
        <>
          <p><strong>Reminders are on.</strong></p>
          {!native && <p className="muted small-text">In a browser, reminders only appear while StatusLoop is open. Install the Android app for reminders that arrive any time.</p>}
          <button className="btn ghost" onClick={() => void test()}>Send a test reminder</button>
        </>
      ) : perm === "unsupported" ? (
        <p className="muted">This browser can't show notifications. Open StatusLoop to see what's due.</p>
      ) : (
        <>
          <p><strong>Turn on reminders</strong></p>
          <p className="muted small-text">{native ? "Allow notifications so StatusLoop can remind you every day." : "Allow notifications. In a browser they only appear while StatusLoop is open."}</p>
          <button className="btn primary" onClick={() => void enable()} disabled={perm === "denied" && !native}>Enable reminders</button>
        </>
      )}
      {msg && <p className="notice" role="status">{msg}</p>}
    </section>
  );
}
