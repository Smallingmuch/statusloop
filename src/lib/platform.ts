import { Capacitor } from "@capacitor/core";

/** True inside the Android (Capacitor) app, false in a normal browser/PWA. */
export const isNative = (): boolean => {
  try { return Capacitor.isNativePlatform(); } catch { return false; }
};
