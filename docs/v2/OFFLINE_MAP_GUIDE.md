# Offline regional maps (Fayz Map Engine V1)

## For users

Profil → **Oflayn xarita** (courier: Profil tab; admin: Sozlamalar → Xarita). Shows each region with its size
(Xorazm ≈ 15 MB), status (Yuklanmagan / Toʻliq emas / Yuklangan / Yangilanish bor), and buttons: Yuklab olish,
Toʻxtatish, Davom ettirish, Yangilash, Tekshirish, Oʻchirish. On mobile data or «save data» the app asks first; it never
downloads by itself. Offline means **viewing the map and searching addresses** — routes, live courier tracking and
placing orders still need the internet.

## How it works

| Step | Detail |
|---|---|
| Storage | IndexedDB `fayz-maps` (stores `packages`, `files`, `chunks`) — same API in the PWA, Android WebView and Electron; `navigator.storage.persist()` is requested |
| Download | files from the manifest (archive, index, 18 glyph ranges, sprite ×4); files > 2 MB in 2 MB `Range` requests, each chunk saved immediately |
| Interruption | chunks already saved are reused; «Davom ettirish» continues (tested: 6 archive requests for 6 chunks after a cut) |
| Integrity | every file SHA-256 = manifest value before the package is «Yuklangan»; mismatch → chunks dropped, error shown |
| Version | a new manifest version shows «Yangilash»; the old version is deleted after the new one verifies |
| Use | `fayzmap://` protocol reads tiles/glyphs/sprite from IndexedDB first; the manifest's last good copy is kept in localStorage |
| Corruption | «Tekshirish» re-hashes every file; a damaged package becomes «Toʻliq emas» |

## Platform status (2026-12-14)

| Platform | Status |
|---|---|
| Chrome desktop / headless (PWA bundle) | PASS — download, cut, resume, offline render, offline search, corruption (`phase05-ui.mjs`) |
| Android WebView (APK) | NOT TESTED — needs a new APK with this bundle (toolchain missing on this Mac); IndexedDB is available in WebView but eviction under storage pressure is possible |
| iPhone Safari PWA | NOT TESTED — Safari may evict IndexedDB after 7 days without use unless the PWA is installed |
| Electron desktop | NOT TESTED |

The HTTP cache and the service worker are not relied on for offline maps.
