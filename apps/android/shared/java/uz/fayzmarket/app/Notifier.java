package uz.fayzmarket.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;

/**
 * System notifications for both apps. Used by the WebView bridge (the app is running) and by the FCM service (the
 * app is in the background or closed). The key is the server notice id ("n<id>"): whichever path comes second for
 * the same notice is dropped, so a notice never shows twice — not even after the user dismissed the first one.
 * Lock screen: VISIBILITY_PRIVATE with a public version that carries no order or customer details.
 */
final class Notifier {
  static final String CHANNEL_OPERATIONS = "operations", CHANNEL_ORDERS = "orders";
  private static final String PREFS = "fayz_notices", SHOWN = "shown";
  private Notifier() { }

  static void channels(Context ctx) {
    if (Build.VERSION.SDK_INT < 26) return;
    NotificationManager manager = ctx.getSystemService(NotificationManager.class);
    AudioAttributes audio = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
    NotificationChannel ops = new NotificationChannel(CHANNEL_OPERATIONS, "Ish jarayoni", NotificationManager.IMPORTANCE_HIGH);
    ops.setDescription("Yangi buyurtmalar, kuryer va toʻlov hodisalari");
    ops.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION), audio);
    ops.enableVibration(true); ops.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
    NotificationChannel orders = new NotificationChannel(CHANNEL_ORDERS, "Buyurtmalar", NotificationManager.IMPORTANCE_DEFAULT);
    orders.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
    manager.createNotificationChannel(ops); manager.createNotificationChannel(orders);
  }

  /** Remembers the key; returns false when this notice was already shown on this phone. */
  private static synchronized boolean claim(Context ctx, String key) {
    SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    String shown = prefs.getString(SHOWN, "");
    String marker = "|" + key + "|";
    if (shown.contains(marker)) return false;
    String next = (shown.isEmpty() ? "|" : shown) + key + "|";
    if (next.length() > 2000) next = "|" + next.substring(next.indexOf('|', next.length() - 1500) + 1);
    prefs.edit().putString(SHOWN, next).apply();
    return true;
  }

  static boolean show(Context ctx, String key, String title, String body, String orderId) {
    channels(ctx);
    if (key == null || key.isEmpty() || !enabled(ctx)) return false;
    String channel = ctx.getPackageName().endsWith(".admin") ? CHANNEL_OPERATIONS : CHANNEL_ORDERS;
    NotificationManager manager = ctx.getSystemService(NotificationManager.class);
    if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(channel).getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
    if (!claim(ctx, key)) return false;
    Intent open = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    if (orderId != null && orderId.matches("\\d{1,12}")) open.putExtra("orderId", orderId);
    PendingIntent tap = PendingIntent.getActivity(ctx, key.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    int icon = ctx.getResources().getIdentifier("ic_stat_fayz", "drawable", ctx.getPackageName());
    boolean newOrder = "Yangi buyurtma!".equals(title);
    Notification.Builder pub = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(ctx, channel) : new Notification.Builder(ctx);
    pub.setSmallIcon(icon).setContentTitle(newOrder ? "Yangi buyurtma!" : "Fayz Market").setContentText(newOrder ? "Fayz Market'ga yangi buyurtma kelib tushdi." : "Yangi bildirishnoma");
    Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(ctx, channel) : new Notification.Builder(ctx);
    builder.setSmallIcon(icon)
      .setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
      .setAutoCancel(true).setContentIntent(tap).setColor(Color.parseColor("#F0B800"))
      .setCategory(Notification.CATEGORY_MESSAGE).setWhen(System.currentTimeMillis()).setShowWhen(true)
      .setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(pub.build());
    if (Build.VERSION.SDK_INT < 26) builder.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
    ctx.getSystemService(NotificationManager.class).notify(key.hashCode(), builder.build());
    return true;
  }

  static boolean enabled(Context ctx) { return Build.VERSION.SDK_INT < 24 || ctx.getSystemService(NotificationManager.class).areNotificationsEnabled(); }
}
