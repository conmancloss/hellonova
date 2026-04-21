/**
 * Nova – Store & Scramjet Bootstrap
 *
 * _CONFIG is set by /config.js (which is loaded first in index.html).
 * This file initialises Scramjet, registers the service worker, and
 * wires up BareMux transport to the resolved Wisp URL.
 *
 * Do NOT set a hardcoded wispurl here – always read from _CONFIG.
 */

// ── Dreamland reactive store ──────────────────────────────────────────────────
const store = $store(
  {
    url: "https://google.com",
    // _CONFIG.wispurl is guaranteed to be set by config.js before this runs
    wispurl: _CONFIG?.wispurl,
    bareurl: _CONFIG?.bareurl || null,
    proxy: "",
    // Epoxy (Wisp transport) is the default; user can switch in settings
    transport: "/epoxy/index.mjs",
  },
  { ident: "nova-settings", backing: "localstorage", autosave: "auto" }
);

// If the user previously saved a custom wispurl, respect it;
// otherwise always use the build/runtime-resolved one.
if (!localStorage.getItem("nova-settings")) {
  // First run – seed from config
  store.wispurl = _CONFIG?.wispurl;
}

self.store = store;

// ── Scramjet controller ───────────────────────────────────────────────────────
if (typeof $scramjetLoadController === "undefined") {
  console.error(
    "[Nova] $scramjetLoadController is not defined — scramjet.all.js failed to load." +
    " Proxy will not work. Check that /scram/scramjet.all.js is present and error-free."
  );
} else {
  const { ScramjetController } = $scramjetLoadController();

  const scramjet = new ScramjetController({
    files: {
      wasm: "/scram/scramjet.wasm.wasm",
      all: "/scram/scramjet.all.js",
      sync: "/scram/scramjet.sync.js",
    },
    flags: {
      rewriterLogs: false,
      scramitize: false,
      cleanErrors: true,
      sourcemaps: true,
    },
  });

  scramjet.init("/sw.js");
  self.scramjet = scramjet; // expose globally so nova.js can call scramjet.createFrame()

  // ── Service worker registration ─────────────────────────────────────────────
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((err) => {
      console.error("[Nova] SW registration failed:", err);
    });
  }

  // ── BareMux transport (Epoxy → Wisp) ───────────────────────────────────────
  if (typeof BareMux === "undefined") {
    console.error("[Nova] BareMux is not defined — baremux/index.js failed to load.");
  } else {
    const connection = new BareMux.BareMuxConnection("/baremux/worker.js");

    // Re-apply transport whenever the store changes (e.g. user updates in settings)
    async function applyTransport() {
      const wisp = store.wispurl;
      const transport = store.transport;
      console.debug("[Nova] Setting transport:", transport, "→", wisp);
      await connection.setTransport(transport, [{ wisp }]);
    }

    applyTransport();

    // Re-apply if the user manually overrides wispurl in settings UI
    if (typeof store.$on === "function") {
      store.$on("wispurl", applyTransport);
      store.$on("transport", applyTransport);
    }
  }
}
