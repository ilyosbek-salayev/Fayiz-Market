package uz.fayzmarket.app;

import android.app.Instrumentation;
import android.content.Context;
import android.os.Bundle;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.concurrent.TimeUnit;

/** Explicit QA-only instrumentation, absent from the shipping APK. Never logs tokens. */
public final class FcmRotationInstrumentation extends Instrumentation {
  @Override public void onCreate(Bundle args) { super.onCreate(args); start(); }
  @Override public void onStart() {
    Bundle result = new Bundle();
    try {
      Context ctx = getTargetContext();
      if (!getStringResource(ctx, "default_api_url").equals("https://fayz-market-api-staging.ilyosbeksalayev240.workers.dev"))
        throw new IllegalStateException("Staging required");
      FirebaseApp.initializeApp(ctx);
      FirebaseMessaging messaging = FirebaseMessaging.getInstance();
      String oldToken = Tasks.await(messaging.getToken(), 45, TimeUnit.SECONDS);
      Tasks.await(messaging.deleteToken(), 45, TimeUnit.SECONDS);
      String newToken = Tasks.await(messaging.getToken(), 60, TimeUnit.SECONDS);
      long until = System.currentTimeMillis() + 15000;
      while (!newToken.equals(Push.token(ctx)) && System.currentTimeMillis() < until) Thread.sleep(200);
      boolean passed = !oldToken.equals(newToken) && newToken.equals(Push.token(ctx)) && oldToken.equals(Push.previousToken(ctx));
      result.putString("result", passed ? "PASS real Firebase token rotated; onNewToken persisted replacement and previous token" : "FAIL token rotation persistence");
      finish(passed ? -1 : 0, result);
    } catch (Exception error) {
      result.putString("result", "FAIL " + error.getClass().getSimpleName()); finish(0, result);
    }
  }
  private String getStringResource(Context ctx, String name) {
    int id = ctx.getResources().getIdentifier(name, "string", ctx.getPackageName());
    return id == 0 ? "" : ctx.getString(id);
  }
}
