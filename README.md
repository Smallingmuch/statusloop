# StatusLoop (local-first + Android)

Reminds you to repost a WhatsApp status every 24 hours for N days. **No account, no server.** Everything is stored on your device.

**StatusLoop never posts for you and never touches WhatsApp.** It reminds you, opens the share sheet with your media and caption, and you pick *WhatsApp → My status* yourself. Then you tell it "Yes, I posted it".

Two ways to run the same code:

| | Browser / PWA | Android app (Capacitor) |
|---|---|---|
| Data | localStorage (details) + IndexedDB (photos/videos) | same, inside the app's WebView |
| Reminders | **Only while the page is open** (a closed tab can't run timers) | Real scheduled notifications that fire with the app closed and are restored after reboot |
| Share to WhatsApp | Web Share API (best on Android Chrome; limited on iOS; falls back to download + copy caption) | Native Android share sheet |

For reliable reminders, use the Android app. The PWA is useful for trying it out.

## Run it in the browser

```bash
npm install
npm run dev          # http://localhost:5173
npm run build && npm run preview
```

## Build the Android app

Requirements: Node 20+, **JDK 21**, Android Studio (latest) with an Android SDK.

```bash
npm install
npm run cap:sync     # builds the web app and copies it into android/
npm run android:open # opens Android Studio; press Run on a device/emulator
# or from the command line (needs ANDROID_HOME set):
npm run android:apk  # -> android/app/build/outputs/apk/debug/app-debug.apk
```

No local toolchain? Push this folder to GitHub and run the **Build Android APK** workflow (Actions tab → Run workflow). It uploads `app-debug.apk` as an artifact. Install it by copying it to the phone (allow "install unknown apps").

On first launch tap **Enable reminders** and allow notifications (Android 13+ asks). Use **Send a test reminder** to check it works.

App id is `app.statusloop.reminder` (change in `capacitor.config.ts` and `android/app/build.gradle` before publishing).

### Android notes
- **Exact timing:** Android 12+ may delay reminders by a few minutes unless you allow *Alarms & reminders* for StatusLoop in system settings.
- **Battery savers:** some phones (Xiaomi, Huawei, Samsung "sleeping apps") kill scheduled alarms. If reminders don't arrive, exclude StatusLoop from battery optimisation.
- Reminders are scheduled up to 7 days ahead per status and re-planned every time you open the app or change something. If you don't open the app for more than a week, reminders stop until you do.

## How it works
- `src/lib/localdb.ts`: `StatusStore`, JSON in localStorage, media bytes in IndexedDB. Corrupt data is backed up under `statusloop.v1.corrupt-<time>`, never silently erased.
- `src/lib/confirm.ts`: "Yes, I posted it": logs, counts the day, schedules the same clock time tomorrow (DST-safe, no drift), completes on the last day. Idempotent.
- `src/lib/reminders.ts`: plans notifications from the saved statuses and syncs them to Android (`@capacitor/local-notifications`) or to in-page timers on the web.
- Edge cases: share unsupported → download + copy caption; paused statuses get no reminders and can't be confirmed; resume never creates a backlog; time-zone change prompt (switch or keep).

## Important limits
- **Your data lives only on this device.** Clearing browser data, uninstalling the app, or "Clear storage" deletes all statuses and media. There is no backup or sync. (Android Auto Backup may restore app data on a new phone, but don't rely on it.)
- Media is stored in the app (browsers may evict it under storage pressure; the app asks for persistent storage).
- iOS: PWA only, limited share support, and reminders only while open. There is no iOS app here.

## Tests
```bash
npm run typecheck && npm test   # 107 unit tests
npx playwright install chromium # first time only
npm run test:e2e                # real browser: localStorage, IndexedDB, service worker
```
**Not covered by any automated test:** the Android build, native notifications, boot restore and the native share sheet. These were wired up per the Capacitor docs but have **not been run on a device or emulator**. Test on a real phone before relying on it. The e2e suite stubs `navigator.share` and the notification display call, since headless Chromium can't do either.

## The older cloud version
The Supabase + web-push version (accounts, server push every 5 minutes) is a separate project (`statusloop.zip`) and is untouched.
