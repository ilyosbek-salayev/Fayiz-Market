package uz.fayzmarket.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/**
 * Fayz Live Delivery — courier location while the screen is off (V2.0 Phase 07, flag background_location).
 * docs/v2/BACKGROUND_LOCATION.md
 *  • A visible foreground service of type "location", started only from the open app for the courier's ACTIVE
 *    deliveries (a user-visible delivery action). It uses the platform LocationManager — no Google Play Services.
 *  • Only the latest position is posted (POST /courier/deliveries/:id/live-fix); nothing is stored on the device.
 *  • Sends only while the app cannot: LiveSendRule keeps it silent as long as the open app publishes over its socket.
 *  • Stops itself when every delivery ended / was reassigned (404/409) or the session ended (401), when location
 *    permission or location services are gone, and from the notification's «To'xtatish» action.
 *  • START_NOT_STICKY: after a force-stop or a process kill it is NOT restarted silently; the session token lives
 *    in memory only.
 */
public class LiveLocationService extends Service implements LocationListener {
  static final String CHANNEL = "fayz_live_delivery";
  static final int NOTIFICATION_ID = 7307;
  static final String ACTION_STOP = "uz.fayzmarket.app.LIVE_STOP";
  private static volatile boolean running;
  /** Told by MainActivity: the app is in front, and when its own live socket last sent a position (LiveSendRule). */
  static volatile boolean onScreen;
  static volatile long socketSentAt;
  private String api, token;
  private long[] orders = new long[0];
  private long lastSent, lastFixTime;
  private Location last;
  private HandlerThread thread;
  private Handler net;

  public static boolean isRunning() { return running; }

  private static boolean canStart(Context ctx, String api, String token, long[] orders) {
    return api != null && api.startsWith("https://") && token != null && token.matches("[a-f0-9]{64}")
        && orders != null && orders.length > 0
        && (Build.VERSION.SDK_INT < 23 || ctx.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED);
  }

  public static void start(Context ctx, String api, String token, long[] orders) {
    // Android requires foreground promotion after startForegroundService, even for a rejected start.
    if (!canStart(ctx, api, token, orders)) { stop(ctx); return; }
    Intent i = new Intent(ctx, LiveLocationService.class).putExtra("api", api).putExtra("token", token).putExtra("orders", orders);
    if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i); else ctx.startService(i);
  }

  public static void stop(Context ctx) { ctx.stopService(new Intent(ctx, LiveLocationService.class)); }

  @Override public IBinder onBind(Intent intent) { return null; }

  @Override public int onStartCommand(Intent intent, int flags, int startId) {
    if (intent == null || ACTION_STOP.equals(intent.getAction())) { stopSelf(); return START_NOT_STICKY; }
    api = intent.getStringExtra("api");
    token = intent.getStringExtra("token");
    long[] o = intent.getLongArrayExtra("orders");
    orders = o == null ? new long[0] : o;
    if (!canStart(this, api, token, orders)) { stopSelf(); return START_NOT_STICKY; }
    startInForeground();
    if (!running) {
      running = true;
      thread = new HandlerThread("fayz-live-net"); thread.start(); net = new Handler(thread.getLooper());
      LocationManager lm = getSystemService(LocationManager.class);
      if (lm == null || !lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) { stopSelf(); return START_NOT_STICKY; }
      try {
        lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 3000L, 5f, this, Looper.getMainLooper());
        if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 10000L, 20f, this, Looper.getMainLooper());
      } catch (SecurityException e) { stopSelf(); }
    }
    return START_NOT_STICKY;
  }

  private void startInForeground() {
    NotificationManager nm = getSystemService(NotificationManager.class);
    if (Build.VERSION.SDK_INT >= 26 && nm != null && nm.getNotificationChannel(CHANNEL) == null) {
      NotificationChannel ch = new NotificationChannel(CHANNEL, "Faol yetkazish joylashuvi", NotificationManager.IMPORTANCE_LOW);
      ch.setDescription("Faqat faol yetkazish vaqtida mijozga joylashuvingiz koʻrsatiladi");
      nm.createNotificationChannel(ch);
    }
    int pf = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;
    PendingIntent open = PendingIntent.getActivity(this, 1, new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), pf);
    PendingIntent stop = PendingIntent.getService(this, 2, new Intent(this, LiveLocationService.class).setAction(ACTION_STOP), pf);
    Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
    b.setSmallIcon(getResources().getIdentifier("ic_stat_fayz", "drawable", getPackageName()))
      .setContentTitle("Faol yetkazish — joylashuv yuborilmoqda")
      .setContentText("Mijoz kuryer joylashuvini koʻradi. Topshirilgach avtomatik toʻxtaydi.")
      .setOngoing(true).setContentIntent(open)
      .addAction(new Notification.Action.Builder(null, "Toʻxtatish", stop).build());
    if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, b.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
    else startForeground(NOTIFICATION_ID, b.build());
  }


  @Override public void onLocationChanged(Location l) {
    if (l == null || (l.hasAccuracy() && l.getAccuracy() > 500f)) return;
    if (last != null && LocationManager.NETWORK_PROVIDER.equals(l.getProvider()) && LocationManager.GPS_PROVIDER.equals(last.getProvider()) && l.getTime() - last.getTime() < 30000L) return; // prefer GPS
    last = l;
    long now = System.currentTimeMillis();
    if (l.getTime() <= lastFixTime || !LiveSendRule.due(now, lastSent, l.hasSpeed() ? l.getSpeed() : 0f, onScreen, socketSentAt)) return;
    lastSent = now; lastFixTime = l.getTime();
    final JSONObject body = new JSONObject();
    try {
      body.put("at", l.getTime()).put("lat", l.getLatitude()).put("lng", l.getLongitude()).put("acc", l.hasAccuracy() ? Math.round(l.getAccuracy()) : 50)
        .put("speed", l.hasSpeed() ? (Object) l.getSpeed() : JSONObject.NULL).put("heading", l.hasBearing() ? (Object) l.getBearing() : JSONObject.NULL);
    } catch (Exception e) { return; }
    final long[] targets = orders.clone();
    net.post(() -> { for (long id : targets) post(id, body.toString()); });
  }

  private void post(long orderId, String json) {
    HttpURLConnection c = null;
    try {
      c = (HttpURLConnection) new URL(api + "/courier/deliveries/" + orderId + "/live-fix").openConnection();
      c.setRequestMethod("POST"); c.setConnectTimeout(10000); c.setReadTimeout(10000); c.setDoOutput(true);
      c.setRequestProperty("Content-Type", "application/json"); c.setRequestProperty("Authorization", "Bearer " + token);
      try (OutputStream out = c.getOutputStream()) { out.write(json.getBytes(StandardCharsets.UTF_8)); }
      int code = c.getResponseCode();
      if (code == 401) { new Handler(Looper.getMainLooper()).post(this::stopSelf); return; }   // signed out
      if (code == 404 || code == 409) removeOrder(orderId);                                    // ended / reassigned
    } catch (Exception ignored) { /* offline: the next fix is tried later; nothing is queued */ }
    finally { if (c != null) c.disconnect(); }
  }

  private void removeOrder(long id) {
    new Handler(Looper.getMainLooper()).post(() -> {
      int n = 0; long[] next = new long[orders.length];
      for (long o : orders) if (o != id) next[n++] = o;
      orders = java.util.Arrays.copyOf(next, n);
      if (n == 0) stopSelf();
    });
  }

  @Override public void onProviderDisabled(String provider) { if (LocationManager.GPS_PROVIDER.equals(provider)) stopSelf(); }
  @Override public void onProviderEnabled(String provider) { }
  @Override public void onStatusChanged(String provider, int status, Bundle extras) { }

  @Override public void onDestroy() {
    running = false;
    LocationManager lm = getSystemService(LocationManager.class);
    if (lm != null) try { lm.removeUpdates(this); } catch (Exception ignored) { }
    if (thread != null) thread.quitSafely();
    token = null;
    super.onDestroy();
  }
}
