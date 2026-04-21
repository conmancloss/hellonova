/// <reference path="../lib/index.d.ts" />

/**
 * Nova Service Worker
 * Registers the Scramjet rewriter as a fetch intercept layer.
 * Loaded from /sw.js – served with Service-Worker-Allowed: / header.
 */

// Firefox COOP/COEP workaround
if (navigator.userAgent.includes("Firefox")) {
  Object.defineProperty(globalThis, "crossOriginIsolated", {
    value: true,
    writable: false,
  });
}

// Polyfill: scramjet.all.js compiled with COMMITHASH=unknown (bare identifier).
// Must be defined in SW scope before importScripts since index.html polyfill
// doesn't reach the service worker context.
if (typeof unknown === "undefined") {
  // eslint-disable-next-line no-var
  var unknown = "unknown";
}

importScripts("/scram/scramjet.all.js");
const { ScramjetServiceWorker } = $scramjetLoadWorker();
const scramjet = new ScramjetServiceWorker();

async function handleRequest(event) {
  await scramjet.loadConfig();
  if (scramjet.route(event)) {
    return scramjet.fetch(event);
  }
  return fetch(event.request);
}

self.addEventListener("fetch", (event) => {
  event.respondWith(handleRequest(event));
});

// Playground passthrough (kept from upstream for compatibility)
let playgroundData;
self.addEventListener("message", ({ data }) => {
  if (data.type === "playgroundData") {
    playgroundData = data;
  }
});

scramjet.addEventListener("request", (e) => {
  if (!playgroundData) return;
  if (!e.url.href.startsWith(playgroundData.origin)) return;

  const headers = {};
  const origin = playgroundData.origin;

  if (e.url.href === origin + "/") {
    headers["content-type"] = "text/html";
    e.response = new Response(playgroundData.html, { headers });
  } else if (e.url.href === origin + "/style.css") {
    headers["content-type"] = "text/css";
    e.response = new Response(playgroundData.css, { headers });
  } else if (e.url.href === origin + "/script.js") {
    headers["content-type"] = "application/javascript";
    e.response = new Response(playgroundData.js, { headers });
  } else {
    e.response = new Response("empty response", { headers });
  }

  e.response.rawHeaders = headers;
  e.response.rawResponse = {
    body: e.response.body,
    headers,
    status: e.response.status,
    statusText: e.response.statusText,
  };
  e.response.finalURL = e.url.toString();
});
