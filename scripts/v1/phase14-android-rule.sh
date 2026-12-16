#!/usr/bin/env bash
# LiveSendRule (when the phone's background service posts a position) on a plain Java runtime. No phone or emulator is used.
set -euo pipefail
cd "$(dirname "$0")/../.."; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; J=apps/android/shared/java/uz/fayzmarket/app
JAVAC=${JAVAC:-"$HOME/.fayz-toolchain/jdk/Contents/Home/bin/javac"}; [ -x "$JAVAC" ] || JAVAC=$(command -v javac); JAVA="$(dirname "$JAVAC")/java"
mkdir -p "$T/uz/fayzmarket/app"; cat > "$T/uz/fayzmarket/app/Check.java" <<'J'
package uz.fayzmarket.app;
final class Check {
  static int bad = 0; static void is(boolean ok, String name) { System.out.println((ok ? "PASS " : "FAIL ") + name); if (!ok) bad++; }
  /** The rule until Phase 13: 5 / 10 / 25 s by speed, whether the app is open or not. */
  static int before() { long sent = 0; int n = 0; for (long t = 1_000_000; t < 1_000_000 + 1_800_000; t += 3_000) { float v = (t / 60_000) % 5 < 3 ? 8f : 0f; if (t - sent >= (v > 3f ? 5_000 : v > .8f ? 10_000 : 25_000)) { sent = t; n++; } } return n; }
  /** 30 minutes, a fix every 3 s; 60 % moving. Returns how many are posted. */
  static int run(boolean onScreen, boolean socket) { long sent = 0, sock = 0; int n = 0; for (long t = 1_000_000; t < 1_000_000 + 1_800_000; t += 3_000) { float v = (t / 60_000) % 5 < 3 ? 8f : 0f; if (socket && t % 4_000 < 3_000) sock = t; if (LiveSendRule.due(t, sent, v, onScreen, sock)) { sent = t; n++; } } return n; }
  public static void main(String[] a) {
    is(!LiveSendRule.due(100_000, 0, 8f, true, 99_000), "app open and its socket sends: the service is silent");
    is(LiveSendRule.due(100_000, 0, 8f, true, 60_000), "app open but the socket has been silent for 40 s: the service takes over");
    is(LiveSendRule.due(100_000, 0, 8f, false, 99_000), "screen off: the service takes over at once");
    is(!LiveSendRule.due(100_000, 89_000, 8f, false, 0) && LiveSendRule.due(100_000, 88_000, 8f, false, 0), "moving: every 12 s");
    is(!LiveSendRule.due(100_000, 61_000, 0f, false, 0) && LiveSendRule.due(100_000, 60_000, 0f, false, 0), "standing: every 40 s");
    is(LiveSendRule.due(100_000, 0, 0f, true, 200_000), "a clock that was set back cannot silence it");
    int open = run(true, true), off = run(false, false); System.out.println("30 minutes, 60 % moving: " + open + " posts with the app open, " + off + " with the screen off (before: " + before() + " in both cases)");
    is(open == 0 && off > 60 && off < 130, "30 minutes: no posts beside the socket, about a hundred with the screen off"); System.exit(bad);
  }
}
J
"$JAVAC" -d "$T/out" "$J/LiveSendRule.java" "$T/uz/fayzmarket/app/Check.java"; "$JAVA" -cp "$T/out" uz.fayzmarket.app.Check
