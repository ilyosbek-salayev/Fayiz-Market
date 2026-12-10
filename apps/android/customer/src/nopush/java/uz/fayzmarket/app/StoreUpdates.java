package uz.fayzmarket.app;

import android.app.Activity;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.InstallStateUpdatedListener;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallStatus;
import com.google.android.play.core.install.model.UpdateAvailability;

/**
 * Google Play In-App Updates (customer app only; docs/AUTOMATIC_UPDATES.md). FLEXIBLE flow: Google Play shows its own
 * consent sheet, downloads in the background while the customer keeps shopping, and the new version is installed only
 * when the app goes to the background — never in the middle of a checkout. Sideloaded installs get no update info from
 * Play and nothing happens. Checked at most once every 12 hours.
 */
final class StoreUpdates {
  private static final int REQUEST = 4711;
  private static AppUpdateManager manager;
  private static boolean downloaded;
  private static final InstallStateUpdatedListener LISTENER = state -> { if (state.installStatus() == InstallStatus.DOWNLOADED) downloaded = true; };

  static void check(Activity activity) {
    try {
      android.content.SharedPreferences prefs = activity.getSharedPreferences("store_updates", Activity.MODE_PRIVATE);
      long now = System.currentTimeMillis();
      if (now - prefs.getLong("checked_at", 0) < 12 * 3600_000L) return;
      prefs.edit().putLong("checked_at", now).apply();
      manager = AppUpdateManagerFactory.create(activity.getApplicationContext());
      manager.registerListener(LISTENER);
      manager.getAppUpdateInfo().addOnSuccessListener(info -> {
        if (info.installStatus() == InstallStatus.DOWNLOADED) { downloaded = true; return; }
        if (info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE && info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)) {
          try { manager.startUpdateFlowForResult(info, activity, AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build(), REQUEST); } catch (Exception ignored) { }
        }
      });
    } catch (Exception ignored) { /* not installed from Play, or Play services missing */ }
  }

  /** App left the screen: finish a downloaded update now (no interruption of the customer). */
  static void onBackground() {
    if (manager != null && downloaded) { downloaded = false; manager.completeUpdate(); }
  }
}
