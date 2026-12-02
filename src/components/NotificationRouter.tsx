import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { resolveTargetUrl } from "../lib/notificationTarget";
import { isNative } from "../lib/platform";

/** Opens /repost/:id when a reminder is tapped in the Android app (the web service worker handles browser taps). */
export default function NotificationRouter() {
  const navigate = useNavigate();
  useEffect(() => {
    if (!isNative()) return;
    let remove: (() => void) | undefined;
    let cancelled = false;
    void import("@capacitor/local-notifications").then(async ({ LocalNotifications }) => {
      const h = await LocalNotifications.addListener("localNotificationActionPerformed", (e) => {
        navigate(resolveTargetUrl(e.notification.extra?.url, window.location.origin));
      });
      if (cancelled) void h.remove(); else remove = () => void h.remove();
    });
    return () => { cancelled = true; remove?.(); };
  }, [navigate]);
  return null;
}
