/**
 * Nova – Proxy Configuration
 * ─────────────────────────────────────────────────────────────────────────────
 * Wisp URL is hardcoded to: ws://85.215.229.230:10970
 *
 * To change the wisp server, update BUILD_TIME_URL below and redeploy.
 *
 * Fallback resolution order:
 *   1. BUILD_TIME_URL (hardcoded, used in production)
 *   2. window.__NOVA_RUNTIME_CONFIG__.wispUrl (Pages Function env var)
 *   3. Auto-detect: wss://<this-host>/wisp/
 */

(function () {
  var BUILD_TIME_URL = "ws://85.215.229.230:10970";

  var runtimeUrl =
    typeof window !== "undefined" &&
    window.__NOVA_RUNTIME_CONFIG__ &&
    window.__NOVA_RUNTIME_CONFIG__.wispUrl;

  var autoUrl =
    (location.protocol === "https:" ? "wss" : "ws") +
    "://" +
    location.host +
    "/wisp/";

  var resolvedWispUrl = BUILD_TIME_URL || runtimeUrl || autoUrl;

  window._CONFIG = {
    wispurl: resolvedWispUrl,
    bareurl: null,
  };

  window.__NOVA_RESOLVED_WISP = resolvedWispUrl;

  if (typeof console !== "undefined") {
    console.debug("[Nova] Wisp transport \u2192", resolvedWispUrl);
  }
})();
