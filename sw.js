// Service worker : permet d'installer Diag Auto sur le téléphone et de l'ouvrir sans réseau.
// Tous les fichiers sont mis en cache dès l'installation : l'appli marche ensuite sans Internet près de la voiture.
const CACHE = "diagauto-v2";
const FICHIERS = [
  "./",
  "icone.svg",
  "index.html",
  "js/app.js",
  "js/historique.js",
  "js/marques/fiat/fiat.js",
  "js/obd/conseils.js",
  "js/obd/defauts-fr.js",
  "js/obd/moniteurs.js",
  "js/obd/obd.js",
  "js/obd/pids.js",
  "js/obd/scan.js",
  "js/obd/uds.js",
  "js/obd/vin.js",
  "js/rapport.js",
  "js/transport/autocom-pont.js",
  "js/transport/autocom.js",
  "js/transport/elm327.js",
  "js/transport/ftdi-webusb.js",
  "js/transport/simulateur.js",
  "js/transport/webserial.js",
  "manifest.json",
  "styles.css"
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((cles) => Promise.all(cles.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.pathname.includes("/api/")) return;
  // réseau d'abord (toujours la dernière version), cache en secours hors ligne
  e.respondWith(
    fetch(e.request)
      .then((r) => { if (r.ok) { const copie = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copie)); } return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
