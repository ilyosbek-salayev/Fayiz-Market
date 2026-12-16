package uz.fayzmarket.app;

/**
 * When the background service sends a position by itself (V2.0 Phase 14). Every post is one Worker request and one request to the
 * order's live object, so it is the substitute for the app's socket, not a second sender beside it:
 *  • app on the screen and its socket sent something in the last 30 s — nothing to do here;
 *  • otherwise 12 s while moving (the customer sees «kechikmoqda» after 15 s) and 40 s while standing (after 45 s).
 * No Android types: scripts/v1/phase14-android-rule.sh checks it on a plain Java runtime.
 */
final class LiveSendRule {
  static final long SOCKET_FRESH = 30_000L, MOVING = 12_000L, STANDING = 40_000L;
  private LiveSendRule() { }

  static boolean due(long now, long lastSent, float speed, boolean onScreen, long socketSentAt) {
    if (onScreen && socketSentAt <= now && now - socketSentAt < SOCKET_FRESH) return false;
    return now - lastSent >= (speed > 0.8f ? MOVING : STANDING);
  }
}
