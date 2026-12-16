# Background location by platform (V2.0 Phase 07)

Flag `background_location` (requires `live_delivery`). Production: off.

## Android (admin/courier app, Java WebView shell)

`apps/android/shared/java/uz/fayzmarket/app/LiveLocationService.java`, declared only in the admin manifest
(`foregroundServiceType="location"`, permissions `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`), bridge
`FayzNative.liveLocationStart/Stop/Running/Supported` in `MainActivity`.

* Started only by the open app (`useLiveCourier`) for the courier's active deliveries — i.e. after a user-visible
  delivery action; the API base must equal the app's own configured origin.
* Visible ongoing notification «Faol yetkazish — joylashuv yuborilmoqda» with **Toʻxtatish**.
* Platform `LocationManager` (GPS, network fallback) — no Google Play Services dependency.
* Posts only the latest fix (`/courier/deliveries/:id/live-fix`), 12 s while moving / 40 s while standing (`LiveSendRule`), and not at all while the open app publishes over its socket; nothing stored on the device.
* Stops itself on 401 (signed out), 404/409 for every delivery (ended / reassigned), GPS provider disabled, missing
  permission, the notification action, or when the app sends `liveLocationStop` (no active delivery, pause, sign-out).
* `START_NOT_STICKY`: after a force-stop or process kill it is **not** restarted; the session token lives in memory only.
* Uses the existing "while in use" location permission (a foreground service started from the visible app); no
  `ACCESS_BACKGROUND_LOCATION` request.
* Current admin build: targetSdk 28, compileSdk 35, versionCode 14.

## Support matrix

| Platform | Status | Notes |
|---|---|---|
| Android foreground (app open) | IMPLEMENTED — browser-tested (Chrome, EMULATION); WebView NOT TESTED | WebSocket publisher |
| Android background / screen off | IMPLEMENTED (code) — **NOT TESTED / BUILD BLOCKED** | needs the Android SDK (licence acceptance is the owner's) to build the APK; OEM battery savers may still stop the service |
| Android force-stopped | by design no tracking (no silent restart) | customer sees «Signal vaqtincha yoʻq» |
| iOS native app | NOT IMPLEMENTED | the existing iOS targets are WebView shells without a location service; no IPA signing |
| iPhone PWA | foreground only | iOS suspends a PWA in the background: tracking pauses, customer sees stale/offline, resumes on return (reconnect + snapshot) |
| Desktop (Electron admin) | foreground only | not a courier device |
| Customer devices | no location collected | watching needs no location permission |

A normal PWA cannot reliably send location while suspended or closed; nothing in this project claims otherwise.
