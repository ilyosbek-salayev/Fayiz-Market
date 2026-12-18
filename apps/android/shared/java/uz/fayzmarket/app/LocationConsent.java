package uz.fayzmarket.app;

/** One foreground WebView request. All methods run on the activity's main thread. */
final class LocationConsent {
  interface Callback { void complete(boolean allowed); }
  interface Resolution { void launch() throws Exception; }
  interface Host {
    boolean trusted();
    boolean permitted();
    boolean enabled();
    void requestPermission();
    void checkSettings(long request);
    void offerSettings(long request);
    void openSettings() throws Exception;
    void dismissExplanation();
  }
  private enum Step { PERMISSION, CHECK, RESOLUTION, EXPLANATION, SETTINGS }
  private final Host host;
  private long sequence, active, systemRequest;
  private Step step, systemStep;
  private Callback callback;

  LocationConsent(Host host) { this.host = host; }

  void begin(Callback next) {
    // Never overwrite a browser callback or attach a new request to an older system dialog.
    if (callback != null || systemRequest != 0 || !host.trusted()) { next.complete(false); return; }
    active = ++sequence;
    callback = next;
    if (host.permitted()) check();
    else {
      step = Step.PERMISSION;
      systemRequest = active; systemStep = step;
      try { host.requestPermission(); }
      catch (RuntimeException unavailable) { systemRequest = 0; finish(false); }
    }
  }

  void permissionResult() {
    if (systemRequest == 0 || systemStep != Step.PERMISSION) return;
    long request = systemRequest; systemRequest = 0;
    if (!current(request, Step.PERMISSION)) return;
    if (!host.permitted()) finish(false);
    else check();
  }

  private void check() {
    if (!host.trusted() || !host.permitted()) { finish(false); return; }
    if (host.enabled()) { finish(true); return; }
    step = Step.CHECK;
    try { host.checkSettings(active); }
    catch (RuntimeException unavailable) { settingsUnavailable(active); }
  }

  void settingsReady(long request) {
    if (!current(request, Step.CHECK)) return;
    if (host.enabled()) finish(true);
    else settingsUnavailable(request);
  }

  void resolve(long request, Resolution resolution) {
    if (!current(request, Step.CHECK)) return;
    if (!host.trusted() || !host.permitted()) { finish(false); return; }
    step = Step.RESOLUTION;
    systemRequest = active; systemStep = step;
    try { resolution.launch(); }
    catch (Exception unavailable) {
      systemRequest = 0; step = Step.CHECK;
      settingsUnavailable(request);
    }
  }

  void settingsUnavailable(long request) {
    if (!current(request, Step.CHECK)) return;
    if (!host.trusted() || !host.permitted()) { finish(false); return; }
    step = Step.EXPLANATION;
    try { host.offerSettings(request); }
    catch (RuntimeException unavailable) { finish(false); }
  }

  void openSettings(long request) {
    if (!current(request, Step.EXPLANATION)) return;
    if (!host.trusted() || !host.permitted()) { finish(false); return; }
    step = Step.SETTINGS;
    systemRequest = active; systemStep = step;
    try { host.openSettings(); }
    catch (Exception unavailable) { systemRequest = 0; finish(false); }
  }

  void decline(long request) {
    if (current(request, Step.EXPLANATION)) finish(false);
  }

  void settingsResult(boolean resolution, boolean accepted) {
    Step expected = resolution ? Step.RESOLUTION : Step.SETTINGS;
    if (systemRequest == 0 || systemStep != expected) return;
    long request = systemRequest; systemRequest = 0;
    if (!current(request, expected)) return;
    // Settings activities normally return RESULT_CANCELED even after the switch was enabled.
    // A declined Play resolution is final; neither path re-prompts or reissues the web request.
    finish((!resolution || accepted) && host.enabled());
  }

  void cancel() { finish(false); }

  void background() {
    // Keep only requests awaiting Android's own permission/resolution/settings activity result.
    if (step == Step.CHECK || step == Step.EXPLANATION) finish(false);
  }

  private boolean current(long request, Step expected) {
    return callback != null && active == request && step == expected;
  }

  private void finish(boolean allowed) {
    if (callback == null) return;
    boolean grant = allowed && host.trusted() && host.permitted() && host.enabled();
    Callback done = callback;
    callback = null; active = 0; step = null;
    host.dismissExplanation();
    done.complete(grant);
  }
}
