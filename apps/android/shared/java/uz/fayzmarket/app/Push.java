package uz.fayzmarket.app;

import android.content.Context;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;

/**
 * Admin and customer apps: Firebase Cloud Messaging. Active only when the build carries a Firebase app configuration
 * (gradle properties fayzFcmAppId / fayzFcmApiKey / fayzFcmProjectId / fayzFcmSenderId → google_* resources that
 * Firebase's own start-up provider reads). Without them every call here is a no-op and the app relies on the live
 * connection while it runs.
 */
final class Push {
  interface Listener { void onToken(String token); }
  private static volatile Listener listener;
  private static final String PREFS = "fayz_push", TOKEN = "token";
  private Push() { }

  static boolean configured(Context ctx) {
    int id = ctx.getResources().getIdentifier("google_app_id", "string", ctx.getPackageName());
    return id != 0 && !ctx.getString(id).isEmpty() && !FirebaseApp.getApps(ctx).isEmpty();
  }
  static String token(Context ctx) { return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(TOKEN, ""); }

  static void init(Context ctx, Listener l) {
    listener = l;
    if (!configured(ctx)) return;
    try {
      FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
        if (task.isSuccessful() && task.getResult() != null) saved(ctx.getApplicationContext(), task.getResult());
      });
    } catch (RuntimeException ignored) { /* Play services missing or Firebase not initialised: stay on the live connection */ }
  }
  static String previousToken(Context ctx) { return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("previous_token", ""); }
  static void registered(Context ctx, String token) {
    if (token.equals(token(ctx))) ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove("previous_token").apply();
  }
  static void detach() { listener = null; }

  /** New or rotated token (FcmService.onNewToken or the first getToken). */
  static void saved(Context ctx, String token) {
    if (token == null || token.isEmpty()) return;
    android.content.SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    String old = prefs.getString(TOKEN, "");
    android.content.SharedPreferences.Editor edit = prefs.edit().putString(TOKEN, token);
    if (!old.isEmpty() && !old.equals(token) && !prefs.contains("previous_token")) edit.putString("previous_token", old);
    edit.apply();
    Listener l = listener; if (l != null) l.onToken(token);
  }
}
