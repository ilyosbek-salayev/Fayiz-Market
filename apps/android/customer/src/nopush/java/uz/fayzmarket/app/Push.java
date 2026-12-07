package uz.fayzmarket.app;

import android.content.Context;

/** Customer app: no FCM (order updates come from the app's own refresh). Same surface as the admin version. */
final class Push {
  interface Listener { void onToken(String token); }
  private Push() { }
  static boolean configured(Context ctx) { return false; }
  static String token(Context ctx) { return ""; }
  static void init(Context ctx, Listener l) { }
  static String previousToken(Context ctx) { return ""; }
  static void registered(Context ctx, String token) { }
  static void detach() { }
}
