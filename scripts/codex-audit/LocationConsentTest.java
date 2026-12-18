package uz.fayzmarket.app;

import java.util.ArrayList;
import java.util.List;

/** JVM regression of the production coordinator with fake Android settings/permission boundaries. */
public final class LocationConsentTest {
  private static int passed;
  private static final class Phone implements LocationConsent.Host {
    boolean trusted = true, permission = true, enabled;
    boolean permissionUnavailable, checkUnavailable, settingsUnavailable;
    int permissionPrompts, checks, explanations, settingsOpened, resolutions;
    long request;
    final List<Boolean> answers = new ArrayList<>();
    final LocationConsent consent = new LocationConsent(this);
    public boolean trusted() { return trusted; }
    public boolean permitted() { return permission; }
    public boolean enabled() { return enabled; }
    public void requestPermission() {
      permissionPrompts++;
      if (permissionUnavailable) throw new IllegalStateException();
    }
    public void checkSettings(long id) {
      request = id; checks++;
      if (checkUnavailable) throw new IllegalStateException();
    }
    public void offerSettings(long id) { request = id; explanations++; }
    public void openSettings() {
      settingsOpened++;
      if (settingsUnavailable) throw new IllegalStateException();
    }
    public void dismissExplanation() { }
    void tap() { consent.begin(answers::add); }
    void resolve() { consent.resolve(request, () -> resolutions++); }
    void fallback() { consent.settingsUnavailable(request); }
    void answers(Boolean... expected) {
      require(answers.equals(java.util.Arrays.asList(expected)), "callback results " + answers);
    }
  }
  private static void require(boolean ok, String message) { if (!ok) throw new AssertionError(message); }
  private static void test(String name, Runnable body) {
    try { body.run(); passed++; System.out.println("PASS " + name); }
    catch (Throwable error) { throw new AssertionError(name, error); }
  }
  public static void main(String[] args) {
    test("startup does not request permissions or settings", () -> {
      Phone p = new Phone(); p.answers();
      require(p.checks + p.permissionPrompts + p.explanations == 0, "startup prompt");
    });
    test("already enabled returns immediately without a settings prompt", () -> {
      Phone p = new Phone(); p.enabled = true; p.tap(); p.answers(true);
      require(p.checks + p.permissionPrompts == 0, "unnecessary prompt");
    });
    test("device off holds original callback until consent and actual enablement", () -> {
      Phone p = new Phone(); p.tap(); p.resolve(); p.answers();
      require(p.resolutions == 1, "native resolution missing");
      p.enabled = true; p.consent.settingsResult(true, true); p.answers(true);
      p.consent.settingsResult(true, true); p.answers(true);
      require(p.checks == 1, "same request retried");
    });
    test("native decline stops even if another actor enabled location", () -> {
      Phone p = new Phone(); p.tap(); p.resolve(); p.enabled = true;
      p.consent.settingsResult(true, false); p.answers(false);
      require(p.explanations == 0, "decline opened fallback");
    });
    test("RESULT_OK with device still off cannot grant", () -> {
      Phone p = new Phone(); p.tap(); p.resolve(); p.consent.settingsResult(true, true); p.answers(false);
    });
    test("app permission denial never opens device settings", () -> {
      Phone p = new Phone(); p.permission = false; p.tap(); p.answers();
      p.consent.permissionResult(); p.answers(false);
      require(p.permissionPrompts == 1 && p.checks == 0, "permission denial confused with GPS off");
    });
    test("new runtime permission continues into the same settings request", () -> {
      Phone p = new Phone(); p.permission = false; p.tap(); p.permission = true;
      p.consent.permissionResult(); p.resolve(); p.enabled = true;
      p.consent.settingsResult(true, true); p.answers(true);
      require(p.permissionPrompts == 1 && p.resolutions == 1, "extra prompt");
    });
    test("coarse permission is sufficient when device location is enabled", () -> {
      Phone p = new Phone(); p.permission = false; p.enabled = true; p.tap();
      // Host.permitted() is fine OR coarse, including Android approximate-only grants.
      p.permission = true; p.consent.permissionResult(); p.answers(true);
      require(p.checks == 0, "accuracy upgrade requested");
    });
    test("fallback opens settings only after explicit user choice and resumes once", () -> {
      Phone p = new Phone(); p.tap(); p.fallback(); p.answers();
      require(p.settingsOpened == 0 && p.explanations == 1, "settings opened without consent");
      p.consent.openSettings(p.request); p.enabled = true;
      p.consent.settingsResult(false, false); p.consent.settingsResult(false, false); p.answers(true);
      require(p.settingsOpened == 1, "duplicate launch");
    });
    test("return from settings with location still off stops cleanly", () -> {
      Phone p = new Phone(); p.tap(); p.fallback(); p.consent.openSettings(p.request);
      p.consent.settingsResult(false, true); p.answers(false);
      require(p.explanations == 1, "fallback loop");
    });
    test("fallback Cancel or Back denies once and allows a later fresh tap", () -> {
      Phone p = new Phone(); p.tap(); p.fallback(); long old = p.request;
      p.consent.decline(old); p.consent.decline(old); p.answers(false);
      p.enabled = true; p.tap(); p.answers(false, true);
      require(p.settingsOpened == 0, "decline opened settings");
    });
    test("unresolvable settings or check exception offers native fallback", () -> {
      Phone p = new Phone(); p.checkUnavailable = true; p.tap();
      require(p.explanations == 1, "missing fallback"); p.consent.decline(p.request); p.answers(false);
    });
    test("failed native resolution launch offers fallback once", () -> {
      Phone p = new Phone(); p.tap();
      p.consent.resolve(p.request, () -> { throw new Exception("no sender"); });
      require(p.explanations == 1, "missing fallback");
      p.consent.openSettings(p.request); p.enabled = true;
      p.consent.settingsResult(false, false); p.answers(true);
    });
    test("missing system settings activity terminates callback", () -> {
      Phone p = new Phone(); p.settingsUnavailable = true; p.tap(); p.fallback();
      p.consent.openSettings(p.request); p.answers(false);
      p.enabled = true; p.tap(); p.answers(false, true);
    });
    test("unavailable runtime permission UI terminates callback", () -> {
      Phone p = new Phone(); p.permission = false; p.permissionUnavailable = true;
      p.tap(); p.answers(false); p.permission = true; p.enabled = true; p.tap(); p.answers(false, true);
    });
    test("duplicate prompt does not overwrite the original callback", () -> {
      Phone p = new Phone(); p.tap(); List<Boolean> other = new ArrayList<>();
      p.consent.begin(other::add); require(other.equals(java.util.Arrays.asList(false)), "overlap retained");
      p.resolve(); p.enabled = true; p.consent.settingsResult(true, true); p.answers(true);
    });
    test("page hide or destruction cancels pending check and ignores late responses", () -> {
      Phone p = new Phone(); p.tap(); long old = p.request; p.consent.cancel();
      p.consent.resolve(old, () -> { throw new AssertionError("stale dialog"); });
      p.consent.settingsUnavailable(old); p.enabled = true; p.consent.settingsReady(old); p.answers(false);
      require(p.explanations == 0, "stale fallback");
    });
    test("old settings check cannot resolve a newer request", () -> {
      Phone p = new Phone(); p.tap(); long old = p.request; p.consent.cancel(); p.tap();
      p.consent.settingsUnavailable(old); p.consent.settingsReady(old);
      require(p.explanations == 0, "stale check accepted");
      p.resolve(); p.enabled = true; p.consent.settingsResult(true, true); p.answers(false, true);
    });
    test("canceled system dialog cannot be adopted by a new tap", () -> {
      Phone p = new Phone(); p.tap(); p.resolve(); p.consent.cancel(); p.tap(); p.answers(false, false);
      p.enabled = true; p.consent.settingsResult(true, true); p.answers(false, false);
      p.tap(); p.answers(false, false, true);
    });
    test("canceled runtime permission result cannot grant a later request", () -> {
      Phone p = new Phone(); p.permission = false; p.tap(); p.consent.cancel(); p.tap();
      p.permission = true; p.enabled = true; p.consent.permissionResult(); p.answers(false, false);
      p.tap(); p.answers(false, false, true);
    });
    test("foreign origin is denied before requesting permission", () -> {
      Phone p = new Phone(); p.trusted = false; p.permission = false; p.tap(); p.answers(false);
      require(p.permissionPrompts + p.checks == 0, "foreign origin prompted");
    });
    test("origin change during resolution cannot grant", () -> {
      Phone p = new Phone(); p.tap(); p.resolve(); p.trusted = false; p.enabled = true;
      p.consent.settingsResult(true, true); p.answers(false);
    });
    test("permission revocation during settings cannot grant", () -> {
      Phone p = new Phone(); p.tap(); p.fallback(); p.consent.openSettings(p.request);
      p.permission = false; p.enabled = true; p.consent.settingsResult(false, false); p.answers(false);
    });
    test("device enabled during check can continue without a dialog", () -> {
      Phone p = new Phone(); p.tap(); p.enabled = true; p.consent.settingsReady(p.request); p.answers(true);
      require(p.resolutions + p.explanations == 0, "unnecessary dialog");
    });
    test("successful settings check cannot pretend the device switch is on", () -> {
      Phone p = new Phone(); p.tap(); p.consent.settingsReady(p.request);
      require(p.explanations == 1, "off switch ignored"); p.consent.decline(p.request); p.answers(false);
    });
    test("late success after fallback timeout does not launch a second UI", () -> {
      Phone p = new Phone(); p.tap(); p.fallback();
      p.resolve(); p.consent.settingsReady(p.request);
      require(p.explanations == 1 && p.resolutions == 0, "double UI");
      p.consent.decline(p.request); p.answers(false);
    });
    test("unrelated activity and duplicate permission results do not complete settings", () -> {
      Phone p = new Phone(); p.tap(); p.resolve(); p.enabled = true;
      p.consent.permissionResult(); p.consent.settingsResult(false, true); p.answers();
      p.consent.settingsResult(true, true); p.answers(true);
    });
    test("backgrounding during a settings check prevents a late consent prompt", () -> {
      Phone p = new Phone(); p.tap(); p.consent.background(); p.resolve(); p.fallback(); p.answers(false);
      require(p.resolutions + p.explanations == 0, "background prompt");
    });
    test("backgrounding for Android consent preserves the original request", () -> {
      Phone p = new Phone(); p.tap(); p.resolve(); p.consent.background(); p.answers();
      p.enabled = true; p.consent.settingsResult(true, true); p.answers(true);
    });
    test("backgrounding for Android location settings preserves the original request", () -> {
      Phone p = new Phone(); p.tap(); p.fallback(); p.consent.openSettings(p.request);
      p.consent.background(); p.answers(); p.enabled = true;
      p.consent.settingsResult(false, false); p.answers(true);
    });
    System.out.println(passed + "/" + passed + " location consent regressions PASS (JVM, fake Android boundaries)");
  }
}
