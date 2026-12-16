package uz.fayzmarket.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.view.WindowManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.EditText;
import android.widget.FrameLayout;
import java.io.File;
import java.io.InputStream;

/**
 * Shared WebView shell for the customer and admin apps. The web UI is bundled in assets and served under
 * <API origin>/__app/ so API calls are same-origin. Native features are exposed through window.FayzNative.
 */
public final class MainActivity extends Activity {
  private WebView web;
  /** Holds the WebView; on Android 15+ (edge-to-edge) its padding keeps content clear of the system bars and keyboard. */
  private FrameLayout root;
  private ValueCallback<Uri[]> files;
  private Uri captureUri;
  private File captureFile;
  private GeolocationPermissions.Callback geoCallback;
  private String geoOrigin;
  private volatile String pendingOrderId;
  private Biometrics biometrics;
  private static final int PICK_FILE = 41, CAPTURE_PHOTO = 42, LOCATION_PERMISSION = 43, NOTIFICATION_PERMISSION = 44;

  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    biometrics = new Biometrics(this);
    clearStaleServerOverride();
    web = new WebView(this);
    web.setBackgroundColor(Color.parseColor("#FAFAF7"));
    root = new FrameLayout(this);
    root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    setContentView(root);
    if (edgeToEdge()) {
      // Android 15+ draws apps under the status/navigation bars and no longer resizes for the keyboard: pad the
      // container by the bars, cutout and keyboard so the web page keeps exactly the area it had before.
      root.setOnApplyWindowInsetsListener((v, insets) -> {
        android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
        android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
        v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
        return WindowInsets.CONSUMED;
      });
    }
    applySystemBars("#FAFAF7", true);
    createChannels();
    StoreUpdates.check(this);
    WebSettings settings = web.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(true); // required for the system file picker
    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    settings.setGeolocationEnabled(true);
    web.addJavascriptInterface(new NativeBridge(), "FayzNative");
    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        String path = uri.getPath();
        if (!sameOrigin(uri) || path == null || !path.startsWith("/__app/")) return null;
        String asset = path.substring("/__app/".length());
        if (asset.contains("..") || asset.isEmpty()) return null;
        try {
          InputStream data = getAssets().open(asset);
          String mime = asset.endsWith(".js") ? "text/javascript" : asset.endsWith(".css") ? "text/css" : asset.endsWith(".svg") ? "image/svg+xml" : asset.endsWith(".png") ? "image/png" : asset.endsWith(".webp") ? "image/webp" : asset.endsWith(".woff2") ? "font/woff2" : asset.endsWith(".json") ? "application/json" : asset.endsWith(".wasm") ? "application/wasm" : asset.endsWith(".html") ? "text/html" : "application/octet-stream";
          java.util.Map<String, String> headers = new java.util.HashMap<>();
          headers.put("Content-Security-Policy", "frame-src 'none'; object-src 'none'; base-uri 'none'");
          headers.put("X-Content-Type-Options", "nosniff");
          return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, data);
        } catch (Exception ignored) { return null; }
      }
      @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        String scheme = uri.getScheme() == null ? "" : uri.getScheme();
        if (scheme.equals("fayzmarket") && "p".equals(uri.getHost())) {
          web.evaluateJavascript("window.dispatchEvent(new CustomEvent('fayz-product',{detail:" + org.json.JSONObject.quote(uri.getLastPathSegment()) + "}))", null);
          return true;
        }
        if (scheme.equals("http") || scheme.equals("https")) {
          String host = uri.getHost() == null ? "" : uri.getHost();
          // The API origin and Telegram's official login page stay inside the app; everything else opens outside.
          if (sameOrigin(uri) && "/__app/index.html".equals(uri.getPath())) {
            web.addJavascriptInterface(new NativeBridge(), "FayzNative"); return false;
          }
          if (scheme.equals("https") && host.equals("oauth.telegram.org") && (uri.getPort() == -1 || uri.getPort() == 443)) {
            web.removeJavascriptInterface("FayzNative"); return false;
          }
          openOutside(uri); return true;
        }
        openOutside(uri); return true; // tel:, geo:, tg: …
      }
      @Override public void onPageFinished(WebView view, String url) { deliverPendingOrder(); }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onJsAlert(WebView view, String url, String message, android.webkit.JsResult result) {
        new AlertDialog.Builder(MainActivity.this).setMessage(message).setPositiveButton("OK", (d, w) -> result.confirm()).setCancelable(false).show(); return true;
      }
      @Override public boolean onJsConfirm(WebView view, String url, String message, android.webkit.JsResult result) {
        new AlertDialog.Builder(MainActivity.this).setMessage(message).setPositiveButton("Ha", (d, w) -> result.confirm()).setNegativeButton("Yoʻq", (d, w) -> result.cancel()).setCancelable(false).show(); return true;
      }
      @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
        if (files != null) files.onReceiveValue(null);
        files = callback;
        if (params.isCaptureEnabled() && startCamera()) return true;
        try { startActivityForResult(params.createIntent(), PICK_FILE); return true; }
        catch (Exception error) { files = null; callback.onReceiveValue(null); return false; }
      }
      /** Location is shared only with the app's own origin and only after the Android permission is granted. */
      @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
        if (!sameOrigin(Uri.parse(origin))) { callback.invoke(origin, false, false); return; }
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) { callback.invoke(origin, true, false); return; }
        geoOrigin = origin; geoCallback = callback;
        requestPermissions(new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }, LOCATION_PERMISSION);
      }
    });
    pendingOrderId = getIntent().getStringExtra("orderId");
    openApp();
    Push.init(this, this::deliverPushToken);
  }

  @Override protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent); setIntent(intent);
    String orderId = intent.getStringExtra("orderId");
    if (orderId != null) { pendingOrderId = orderId; deliverPendingOrder(); }
  }
  private void deliverPendingOrder() {
    if (pendingOrderId == null || web == null) return;
    Uri current = Uri.parse(web.getUrl() == null ? "" : web.getUrl());
    if (!sameOrigin(current) || !"/__app/index.html".equals(current.getPath()) || !pendingOrderId.matches("\\d{1,12}")) return;
    // Keep the intent until the signed-in page acknowledges it (cold start / biometric unlock may take time).
    web.evaluateJavascript("window.dispatchEvent(new CustomEvent('fayz-open-order',{detail:" + org.json.JSONObject.quote(pendingOrderId) + "}))", null);
  }

  private String defaultApiUrl() { return getString(getResources().getIdentifier("default_api_url", "string", getPackageName())); }
  /**
   * Release (non-debuggable) builds always use the production API baked into the build: the address cannot be
   * changed on the device. Only a developer's debug build may point at another server (Texnik sozlamalar).
   */
  private String apiUrl() {
    if (!debuggable()) return defaultApiUrl().replaceAll("/+$", "");
    return getPreferences(MODE_PRIVATE).getString("api_url", defaultApiUrl()).replaceAll("/+$", "");
  }
  /** A release build installed over a debug build drops any test-server address (and the biometric session tied to it). */
  private void clearStaleServerOverride() {
    if (debuggable()) return;
    String saved = getPreferences(MODE_PRIVATE).getString("api_url", null);
    if (saved == null) return;
    if (!saved.replaceAll("/+$", "").equals(defaultApiUrl().replaceAll("/+$", ""))) biometrics.disable();
    getPreferences(MODE_PRIVATE).edit().remove("api_url").apply();
  }
  private boolean sameOrigin(Uri uri) { return OriginPolicy.sameOrigin(apiUrl(), uri.toString()); }
  private void openApp() {
    String url = apiUrl() + "/__app/index.html";
    Uri incoming = getIntent().getData();
    if (incoming != null && "fayzmarket".equals(incoming.getScheme()) && "p".equals(incoming.getHost())) {
      String slug = incoming.getLastPathSegment();
      if (slug != null && slug.matches("[a-z0-9-]+")) url += "#/p/" + slug;
    }
    web.addJavascriptInterface(new NativeBridge(), "FayzNative");
    web.loadUrl(url);
  }
  private void openOutside(Uri uri) {
    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (ActivityNotFoundException ignored) { }
  }

  // ---------- Camera: full-resolution photo into the app cache (not the gallery) ----------
  private boolean startCamera() {
    try {
      File dir = new File(getCacheDir(), "captures");
      if (!dir.exists() && !dir.mkdirs()) return false;
      File[] old = dir.listFiles(); if (old != null) for (File f : old) if (f.lastModified() < System.currentTimeMillis() - 86_400_000L) f.delete();
      captureFile = new File(dir, "photo-" + System.currentTimeMillis() + ".jpg");
      captureUri = Uri.parse("content://" + getPackageName() + ".captures/" + captureFile.getName());
      Intent intent = new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE);
      intent.putExtra(android.provider.MediaStore.EXTRA_OUTPUT, captureUri);
      intent.setClipData(ClipData.newRawUri("photo", captureUri));
      intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
      startActivityForResult(intent, CAPTURE_PHOTO);
      return true;
    } catch (Exception noCameraApp) { captureUri = null; captureFile = null; return false; }
  }

  @Override protected void onActivityResult(int request, int result, Intent data) {
    super.onActivityResult(request, result, data);
    if (files == null) return;
    if (request == PICK_FILE) files.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
    else if (request == CAPTURE_PHOTO) files.onReceiveValue(result == RESULT_OK && captureFile != null && captureFile.length() > 0 ? new Uri[] { captureUri } : null);
    files = null;
  }

  @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
    if (request != LOCATION_PERMISSION || geoCallback == null) return;
    boolean granted = false; for (int r : results) granted |= r == PackageManager.PERMISSION_GRANTED;
    geoCallback.invoke(geoOrigin, granted, false); geoCallback = null; geoOrigin = null;
  }

  // ---------- Notifications ----------
  private void createChannels() { Notifier.channels(this); }
  private void showNotification(String key, String title, String body, String orderId) {
    askNotificationPermissionOnce();
    Notifier.show(this, key, title, body, orderId);
  }
  /**
   * Android 13+ apps targeting API 33+ must ask for POST_NOTIFICATIONS. Asked once, the first time the page wants to
   * show a notice (an order status change), never at start-up; the answer is final until the user changes settings.
   */
  void askNotificationPermissionOnce() {
    if (Build.VERSION.SDK_INT < 33 || getApplicationInfo().targetSdkVersion < 33) return;
    if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
    android.content.SharedPreferences prefs = getPreferences(MODE_PRIVATE);
    if (prefs.getBoolean("notification_permission_asked", false)) return;
    prefs.edit().putBoolean("notification_permission_asked", true).apply();
    requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, NOTIFICATION_PERMISSION);
  }
  /** FCM token issued or rotated: hand it to the page, which registers it for the signed-in session. */
  private void deliverPushToken(String token) {
    runOnUiThread(() -> {
      if (web == null) return;
      Uri current = Uri.parse(web.getUrl() == null ? "" : web.getUrl());
      if (!sameOrigin(current) || !"/__app/index.html".equals(current.getPath())) return;
      web.evaluateJavascript("window.dispatchEvent(new CustomEvent('fayz-push-token',{detail:" + org.json.JSONObject.quote(token) + "}))", null);
    });
  }
  @Override protected void onStart() { super.onStart(); LiveLocationService.onScreen = true; }
  @Override protected void onStop() { LiveLocationService.onScreen = false; StoreUpdates.onBackground(); super.onStop(); }
  @Override protected void onDestroy() { Push.detach(); super.onDestroy(); }

  // ---------- Menu / debug API address ----------
  @Override public boolean onCreateOptionsMenu(Menu menu) { if (debuggable()) menu.add("API manzili"); menu.add("Yangilash"); return true; }
  @Override public boolean onOptionsItemSelected(MenuItem item) {
    if (item.getTitle().equals("Yangilash")) { web.reload(); return true; }
    if (debuggable()) showApiDialog();
    return true;
  }
  private void showApiDialog() {
    if (!debuggable()) return;
    EditText field = new EditText(this); field.setSingleLine(true); field.setText(apiUrl());
    new AlertDialog.Builder(this).setTitle("Server (API) manzili").setView(field).setPositiveButton("Saqlash", (d, w) -> {
      String value = field.getText().toString().trim();
      if (!value.matches("https?://[^/ ]+(?::[0-9]+)?/?")) { new AlertDialog.Builder(this).setMessage("Toʻliq http:// yoki https:// manzil kiriting").setPositiveButton("OK", null).show(); return; }
      if (!value.replaceAll("/+$", "").equals(apiUrl())) biometrics.disable();
      getPreferences(MODE_PRIVATE).edit().putString("api_url", value).apply(); openApp();
    }).setNegativeButton("Bekor qilish", null).show();
  }
  /** Back closes the top in-page layer first (window.fayzBack), then WebView history (store map), then leaves. */
  @Override public void onBackPressed() {
    web.evaluateJavascript("(function(){try{return !!(window.fayzBack&&window.fayzBack());}catch(e){return false;}})()", handled -> {
      if ("true".equals(handled)) return;
      if (web.canGoBack()) web.goBack(); else MainActivity.super.onBackPressed();
    });
  }
  private void openAppSettings() { try { startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (ActivityNotFoundException ignored) { } }
  private boolean debuggable() { return (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0; }
  /** True when the system enforces edge-to-edge (Android 15+ for apps targeting API 35+). */
  private boolean edgeToEdge() { return Build.VERSION.SDK_INT >= 35 && getApplicationInfo().targetSdkVersion >= 35; }
  private void applySystemBars(String color, boolean light) {
    try {
      int value = Color.parseColor(color);
      if (edgeToEdge()) {
        // Bar colours are ignored on Android 15+: the container behind the bars carries the colour instead.
        root.setBackgroundColor(value);
        int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        WindowInsetsController controller = getWindow().getInsetsController();
        if (controller != null) controller.setSystemBarsAppearance(light ? mask : 0, mask);
        return;
      }
      getWindow().setStatusBarColor(value);
      int flags = getWindow().getDecorView().getSystemUiVisibility();
      flags = light ? flags | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : flags & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
      if (Build.VERSION.SDK_INT >= 26) {
        getWindow().setNavigationBarColor(value);
        flags = light ? flags | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : flags & ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
      }
      getWindow().getDecorView().setSystemUiVisibility(flags);
    } catch (Exception ignored) { }
  }
  void callback(String id, boolean ok, String value) {
    runOnUiThread(() -> {
      Uri current = Uri.parse(web.getUrl() == null ? "" : web.getUrl());
      if (!sameOrigin(current) || !"/__app/index.html".equals(current.getPath())) return;
      web.evaluateJavascript("window.__fayzNative&&window.__fayzNative(" + org.json.JSONObject.quote(id) + "," + ok + "," + org.json.JSONObject.quote(value) + ")", null);
    });
  }

  private final class NativeBridge {
    @JavascriptInterface public void share(String text) { runOnUiThread(() -> { Intent send = new Intent(Intent.ACTION_SEND); send.setType("text/plain"); send.putExtra(Intent.EXTRA_TEXT, text); startActivity(Intent.createChooser(send, "Ulashish")); }); }
    @JavascriptInterface public boolean isDebug() { return debuggable(); }
    @JavascriptInterface public void openApiSettings() { if (debuggable()) runOnUiThread(MainActivity.this::showApiDialog); }
    @JavascriptInterface public void reload() { runOnUiThread(() -> web.reload()); }
    @JavascriptInterface public void setSystemBars(String color, boolean light) { runOnUiThread(() -> applySystemBars(color, light)); }
    @JavascriptInterface public void notify(String key, String title, String body, String orderId) { runOnUiThread(() -> showNotification(key, title, body, orderId)); }
    @JavascriptInterface public void keepScreenOn(boolean on) { runOnUiThread(() -> { if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); }); }
    @JavascriptInterface public void openExternal(String url) {
      Uri uri = Uri.parse(url); String scheme = uri.getScheme() == null ? "" : uri.getScheme();
      if (scheme.equals("tel") || scheme.equals("https") || scheme.equals("geo")) runOnUiThread(() -> openOutside(uri));
    }
    @JavascriptInterface public String biometricStatus() { return biometrics.status(); }
    @JavascriptInterface public boolean biometricStored() { return biometrics.stored(); }
    @JavascriptInterface public void biometricEnable(String secret, String id) { runOnUiThread(() -> biometrics.enable(secret, (ok, value) -> callback(id, ok, value))); }
    @JavascriptInterface public void biometricUnlock(String id) { runOnUiThread(() -> biometrics.unlock((ok, value) -> callback(id, ok, value))); }
    @JavascriptInterface public void biometricDisable() { biometrics.disable(); }
    // 1.2.4: push + notification health for the «Bildirishnomalar» panel.
    @JavascriptInterface public String pushToken() { return Push.token(MainActivity.this); }
    @JavascriptInterface public String pushPreviousToken() { return Push.previousToken(MainActivity.this); }
    @JavascriptInterface public void pushRegistered(String token) { if (token != null) Push.registered(MainActivity.this, token); }
    @JavascriptInterface public String pendingOrder() { return pendingOrderId == null ? "" : pendingOrderId; }
    @JavascriptInterface public void acknowledgeOrder(String id) { if (id != null && id.equals(pendingOrderId)) pendingOrderId = null; }
    @JavascriptInterface public void pushSignedIn(boolean on) {
      getSharedPreferences("fayz_push", MODE_PRIVATE).edit().putBoolean("signed_in", on).apply();
      if (!on) getSystemService(NotificationManager.class).cancelAll();
    }
    /** unconfigured (no Firebase in this build) · denied (notifications off) · pending (no token yet) · ready */
    @JavascriptInterface public String pushStatus() {
      if (!Notifier.enabled(MainActivity.this)) return "denied";
      if (!Push.configured(MainActivity.this)) return "unconfigured";
      return Push.token(MainActivity.this).isEmpty() ? "pending" : "ready";
    }
    /** Installed versionCode (update notice in the admin app compares it with the published release). */
    @JavascriptInterface public long appVersionCode() {
      try { android.content.pm.PackageInfo p = getPackageManager().getPackageInfo(getPackageName(), 0); return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode; } catch (Exception e) { return 0; }
    }
    /** Phase 07 background location (admin/courier app only; the service is declared only in the admin manifest). */
    @JavascriptInterface public boolean liveLocationSupported() {
      try { getPackageManager().getServiceInfo(new android.content.ComponentName(MainActivity.this, LiveLocationService.class), 0); return true; } catch (Exception e) { return false; }
    }
    @JavascriptInterface public boolean liveLocationRunning() { return LiveLocationService.isRunning(); }
    /** Started by the open app for the courier's active deliveries; the API base must be this app's own origin. */
    @JavascriptInterface public void liveLocationStart(String api, String token, String orderIds) {
      runOnUiThread(() -> {
        if (api == null || !api.replaceAll("/+$", "").equals(apiUrl()) || !liveLocationSupported()) return;
        String[] parts = orderIds == null ? new String[0] : orderIds.split(",");
        long[] ids = new long[parts.length]; int n = 0;
        for (String p : parts) { try { long v = Long.parseLong(p.trim()); if (v > 0) ids[n++] = v; } catch (Exception ignored) { } }
        if (n == 0) { LiveLocationService.stop(MainActivity.this); return; }
        LiveLocationService.start(MainActivity.this, apiUrl(), token, java.util.Arrays.copyOf(ids, n));
      });
    }
    /** The page sent a position over its live socket: the service stays silent for a while (LiveSendRule). */
    @JavascriptInterface public void liveLocationSent() { LiveLocationService.socketSentAt = System.currentTimeMillis(); }
    @JavascriptInterface public void liveLocationStop() { runOnUiThread(() -> LiveLocationService.stop(MainActivity.this)); }
    @JavascriptInterface public void requestNotifications() { runOnUiThread(MainActivity.this::askNotificationPermissionOnce); }
    @JavascriptInterface public boolean notificationsEnabled() { return Notifier.enabled(MainActivity.this); }
    @JavascriptInterface public boolean batteryRestricted() {
      if (Build.VERSION.SDK_INT < 23) return false;
      android.os.PowerManager pm = getSystemService(android.os.PowerManager.class);
      return pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName());
    }
    @JavascriptInterface public void openNotificationSettings() {
      runOnUiThread(() -> { if (Build.VERSION.SDK_INT < 26) { openAppSettings(); return; } try { startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName())); } catch (ActivityNotFoundException e) { openAppSettings(); } });
    }
    @JavascriptInterface public void openBatterySettings() {
      runOnUiThread(() -> { try { startActivity(new Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); } catch (ActivityNotFoundException e) { openAppSettings(); } });
    }
  }
}
