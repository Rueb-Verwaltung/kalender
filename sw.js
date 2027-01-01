// App-Dateien: siehe /sw-schnell.js.
// OneDrive-Inhalte und Anmeldung werden NIE zwischengespeichert (andere Herkunft).
const CACHE = "kalender-v102";
importScripts("/sw-schnell.js");   // C196: sofort aus dem Speicher, Neues über ?v=
importScripts("/laden.js?v=1");   // C208: Video und Musik aus dem OneDrive in Teilstücken, nie zwischengespeichert
const DATEIEN = ["./", "index.html", "app.css", "config.js", "nachholen.js", "speicher.js", "ergaenzen.js", "tagesdaten.js", "kern.js", "excel-abgleich.js", "import-ics.js", "ordnerbaum.js", "pdf.js", "ablage.js", "uhrzeit.js", "kontostand.js", "eml.js", "anzeige.js", "app.js", "lib/jszip.min.js", "fonts/barlow-400.woff2", "fonts/barlow-500.woff2", "fonts/barlow-600.woff2", "manifest.webmanifest", "icons/icon-192.png", "icons/logo.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(DATEIEN.map((d) => new Request(d, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith("kalender-") && x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (RB_STROM.passt(e)) return RB_STROM.antworten(e);
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  SCHNELL.antworten(e, CACHE);
});
