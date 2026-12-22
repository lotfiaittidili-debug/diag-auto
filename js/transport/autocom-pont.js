// Client du pont local vers la valise Autocom CDP (voir serveur.mjs).
// Le langage de la valise n'étant pas encore décodé, ce module sert à l'analyser :
// état, identité, échanges d'octets bruts et balayage des vitesses.

async function appel(methode, chemin, corps) {
  const r = await fetch(chemin, {
    method: methode,
    headers: corps ? { "Content-Type": "application/json" } : undefined,
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const j = await r.json().catch(() => ({ erreur: "réponse invalide du serveur" }));
  if (!r.ok || j.erreur) throw new Error(j.erreur || `Erreur ${r.status}`);
  return j;
}

/** Vrai si l'application est servie par le serveur local du PC (pont USB disponible). */
export async function pontDisponible() {
  try { const r = await fetch("/api/autocom/etat", { method: "GET" }); return r.headers.get("content-type")?.includes("json") ?? false; } catch { return false; }
}

export const PontAutocom = {
  nom: "pont PC",
  etat: () => appel("GET", "/api/autocom/etat"),
  ouvrir: (baud, parite = 0, stop = 0) => appel("POST", "/api/autocom/ouvrir", { baud, parite, stop }),
  echanger: (hex, delai = 800, fin = null) => appel("POST", "/api/autocom/echange", { hex, delai, fin }),
  fermer: () => appel("POST", "/api/autocom/fermer"),
};

export const VITESSES = [9600, 10400, 19200, 38400, 57600, 115200, 230400, 250000, 460800, 500000, 921600, 1000000];

/** Sondes d'identification inoffensives (aucune n'est une commande véhicule). */
export const SONDES = [
  ["retour chariot", "0d"],
  ["ATI (style ELM)", "4154490d"],
  ["? + CR", "3f0d"],
  ["octet 00", "00"],
  ["octet 55", "55"],
  ["octet AA", "aa"],
  ["octet FF", "ff"],
  ["trame vide AA 00", "aa00"],
];

/**
 * Balaye les vitesses et les sondes, rapporte chaque réponse non vide.
 * @param {(ligne:string)=>void} rapport
 */
export async function balayer(rapport, arret = () => false, liaison = PontAutocom) {
  const trouves = [];
  for (const baud of VITESSES) {
    if (arret()) break;
    await liaison.ouvrir(baud);
    const spont = await liaison.echanger("", 400);
    if (spont.n) { rapport(`${baud} bauds, émis spontanément : ${spont.recu} | ${spont.texte}`); trouves.push({ baud, sonde: "spontané", ...spont }); }
    for (const [nom, hex] of SONDES) {
      if (arret()) break;
      const r = await liaison.echanger(hex, 400);
      if (r.n) { rapport(`${baud} bauds, ${nom} → ${r.recu} | ${r.texte}`); trouves.push({ baud, sonde: nom, ...r }); }
    }
    rapport(`${baud} bauds : terminé`);
  }
  await liaison.fermer();
  return trouves;
}
