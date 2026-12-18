package uz.fayzmarket.app;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * Receives the Worker's FCM data messages (also when the app is in the background or was swiped away; not after a
 * Force stop — Android blocks that until the app is opened again). Builds the same notification as the running
 * app, keyed by the server notice id, so the two paths never double up.
 */
public final class FcmService extends FirebaseMessagingService {
  @Override public void onNewToken(String token) { Push.saved(getApplicationContext(), token); }

  @Override public void onMessageReceived(RemoteMessage message) {
    // A queued provider message can arrive after an offline logout. Suppress it locally as well.
    if (!getSharedPreferences("fayz_push", MODE_PRIVATE).getBoolean("signed_in", false)) return;
    Map<String, String> data = message.getData();
    if ("uz.fayzmarket.customer".equals(getPackageName())) {
      String binding = getSharedPreferences("fayz_push", MODE_PRIVATE).getString("binding", "");
      if (!"customer".equals(data.get("audience")) || binding.isEmpty() || !binding.equals(data.get("binding"))) return;
    } else if ("customer".equals(data.get("audience"))) return;
    // Same Firebase app/package may be used by the separately labelled staging APK.
    // Never display a queued message from the other backend after changing builds.
    int sourceId = getResources().getIdentifier("default_api_url", "string", getPackageName());
    if (sourceId == 0 || !getString(sourceId).replaceAll("/+$", "").equals(data.get("source"))) return;
    String id = data.get("notificationId");
    if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0)
      android.util.Log.i("FayzFcm", "received notice=" + (id != null && id.matches("\\d{1,12}") ? id : "unknown"));
    String title = data.get("title"), body = data.get("body");
    if (title == null || title.isEmpty()) return;
    String key = id != null && id.matches("\\d{1,12}") ? "n" + id : "p" + message.getMessageId();
    Notifier.show(getApplicationContext(), key, title, body == null ? "" : body, data.get("orderId"));
  }
}
