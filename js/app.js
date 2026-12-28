// Diag Auto : interface principale.
import { LiaisonWebSerial } from "./transport/webserial.js";
import { LiaisonSimulee } from "./transport/simulateur.js";
import { Elm327 } from "./transport/elm327.js";
import { Autocom } from "./transport/autocom.js";
import { ServiceOBD, hex2 } from "./obd/obd.js";
import { PIDS, PIDS_TABLEAU, PIDS_FAP } from "./obd/pids.js";
import { libelleDefaut, estDefautFAP } from "./obd/defauts-fr.js";
import { ClientDiag } from "./obd/uds.js";
import { FIAT, identifierMoteur, lireMesuresFAP, explorerDID, DIDS_RELEVES_MOTEUR } from "./marques/fiat/fiat.js";
import { conseilsPour } from "./obd/conseils.js";
import { decoderMoniteurs } from "./obd/moniteurs.js";
import { decoderVIN } from "./obd/vin.js";
import { scannerCalculateurs } from "./obd/scan.js";
import { PontAutocom, VITESSES, balayer, pontDisponible } from "./transport/autocom-pont.js";
import { ValiseWebUSB } from "./transport/ftdi-webusb.js";
import { genererRapport } from "./rapport.js";
import * as Historique from "./historique.js";

const $ = (id) => document.getElementById(id);
const etat = {
  liaison: null,
  elm: null,
  obd: null,
  pids: [],
  direct: false,
  historique: new Map(),
  derniereValeurs: new Map(),
  clientMoteur: null,
  regenEnCours: false,
  arretExplorer: false,
};

/* ---------- Journal ---------- */
const lignesJournal = [];
function journal(sens, texte) {
  const h = new Date().toLocaleTimeString("fr-FR", { hour12: false });
  lignesJournal.push(`${h} ${sens} ${texte.replace(/\n/g, " | ")}`);
  if (lignesJournal.length > 3000) lignesJournal.splice(0, 1000);
  if ($("page-journal").classList.contains("actif")) afficherJournal();
}
function afficherJournal() {
  const el = $("journal");
  el.textContent = lignesJournal.slice(-600).join("\n");
  el.scrollTop = el.scrollHeight;
}
$("btnCopierJournal").onclick = () => navigator.clipboard.writeText(lignesJournal.join("\n"));
$("btnViderJournal").onclick = () => { lignesJournal.length = 0; afficherJournal(); };

/* ---------- Onglets ---------- */
document.querySelectorAll("#onglets button").forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll("#onglets button").forEach((x) => x.classList.toggle("actif", x === b));
    document.querySelectorAll(".page").forEach((p) => p.classList.toggle("actif", p.id === `page-${b.dataset.onglet}`));
    if (b.dataset.onglet === "journal") afficherJournal();
    if (b.dataset.onglet === "fap") actualiserConditions();
    if (b.dataset.onglet === "historique") afficherHistorique();
    if (b.dataset.onglet === "valise") etatValise();
  };
});
function activerOnglets(actif) {
  document.querySelectorAll("#onglets button").forEach((b) => {
    if (!["connexion", "journal", "historique", "valise"].includes(b.dataset.onglet)) b.disabled = !actif;
  });
  $("btnRapport").disabled = !actif;
}

/* ---------- Connexion ---------- */
document.querySelectorAll('input[name="interface"]').forEach((r) => {
  r.onchange = () => { $("reglagesSerie").hidden = r.value !== "serie" || !r.checked; };
});

function message(id, texte, type = "") {
  const el = $(id);
  el.textContent = texte;
  el.className = `message ${type}`;
}

function etatConnexion(mode, texte) {
  const el = $("etatConnexion");
  el.className = `etat-connexion ${mode}`;
  $("texteConnexion").textContent = texte;
}

// Efface les mesures de la connexion précédente : aucune condition de régénération ne doit rester verte
// avec des valeurs d'une autre interface (par exemple du simulateur).
function reinitialiserMesures(simulation = false) {
  etat.derniereValeurs.clear();
  etat.tension = null;
  etat.derniersDefauts = null;
  etat.simulation = simulation;
  $("bandeauSimulation").hidden = !simulation;
}

$("btnConnecter").onclick = async () => {
  const choix = document.querySelector('input[name="interface"]:checked').value;
  reinitialiserMesures(choix === "simulateur");
  $("btnConnecter").disabled = true;
  etatConnexion("encours", "Connexion…");
  message("msgConnexion", "Connexion à l'interface…");
  try {
    let info;
    if (choix === "autocom") {
      etat.liaison = await valiseActive();
      etat.elm = new Autocom(etat.liaison, journal);
      message("msgConnexion", "Connexion à la valise puis recherche du protocole du véhicule (jusqu'à 20 s)…");
      info = await etat.elm.initialiser();
      etat.liaison.nom = "valise Autocom CDP";
    } else {
      etat.liaison = choix === "simulateur" ? new LiaisonSimulee() : new LiaisonWebSerial({ baud: Number($("baud").value) });
      await etat.liaison.ouvrir();
      etat.elm = new Elm327(etat.liaison, journal);
      message("msgConnexion", "Recherche du protocole du véhicule (jusqu'à 15 s)…");
      info = await etat.elm.initialiser($("protocole").value);
    }
    etat.obd = new ServiceOBD(etat.elm);
    $("infoProtocole").textContent = info.nomProtocole;
    etat.pids = await etat.obd.detecterPids();
    etatConnexion("connecte", `Connecté : ${etat.liaison.nom}`);
    message("msgConnexion", `Interface : ${info.version}. Protocole : ${info.nomProtocole}.`, "ok");
    activerOnglets(true);
    $("btnDeconnecter").hidden = false;
    construireJauges();
    afficherPidsSupportes();
    await resumeVehicule();
    majTension();
  } catch (e) {
    console.error(e);
    etatConnexion("", "Déconnecté");
    reinitialiserMesures(false);
    message("msgConnexion", e.name === "NotFoundError" ? "Aucun port choisi." : e.message, "erreur");
    try { await etat.liaison?.fermer(); } catch { /* rien */ }
    $("btnConnecter").disabled = false;
  }
};

$("btnDeconnecter").onclick = async () => {
  etat.direct = false;
  try { await etat.liaison?.fermer(); } catch { /* rien */ }
  etat.liaison = etat.elm = etat.obd = etat.clientMoteur = null;
  reinitialiserMesures(false);
  activerOnglets(false);
  etatConnexion("", "Déconnecté");
  $("btnDeconnecter").hidden = true;
  $("btnConnecter").disabled = false;
  $("resumeVehicule").hidden = true;
  $("infoTension").textContent = "— V";
  $("infoProtocole").textContent = "";
  message("msgConnexion", "");
};

async function majTension() {
  if (!etat.elm) return;
  try {
    const v = await etat.elm.tension();
    if (v) $("infoTension").textContent = `${v.toFixed(1)} V`;
    etat.tension = v;
  } catch { /* ignoré */ }
  setTimeout(majTension, 10000);
}

async function resumeVehicule() {
  const tuiles = [];
  const st = await etat.obd.etat();
  const vin = await etat.obd.lireVIN().catch(() => null);
  etat.vin = vin;
  const dv = decoderVIN(vin);
  if (dv?.constructeur) tuiles.push(["Constructeur", dv.constructeur + (dv.annee ? ` (${dv.annee})` : "")]);
  if (dv?.estFiat) $("marque").value = "fiat";
  const noms = await etat.obd.lireNomsCalculateurs().catch(() => []);
  tuiles.push(["VIN", vin || "non communiqué"]);
  if (noms.length) tuiles.push(["Calculateur", noms.map((n) => n.nom).join(", ")]);
  if (st) {
    tuiles.push(["Voyant moteur", st.mil ? "ALLUMÉ" : "éteint", st.mil]);
    tuiles.push(["Défauts mémorisés", String(st.nbDefauts), st.nbDefauts > 0]);
    tuiles.push(["Motorisation", st.diesel ? "Diesel" : "Essence"]);
  }
  const fap = PIDS_FAP.filter((p) => etat.pids.includes(p)).length;
  tuiles.push(["Mesures FAP OBD", fap ? `${fap} disponible(s)` : "non disponibles"]);
  $("tuilesResume").innerHTML = tuiles.map(([t, v, a]) => `<div class="tuile ${a ? "alerte" : ""}"><div class="t">${t}</div><div class="v">${echap(v)}</div></div>`).join("");
  $("resumeVehicule").hidden = false;
}

function afficherPidsSupportes() {
  $("pidsSupportes").innerHTML = etat.pids
    .filter((p) => p % 0x20 !== 0)
    .map((p) => `<span title="PID ${hex2(p)}">${PIDS[p]?.nom || `PID ${hex2(p)}`}</span>`).join("");
}

/* ---------- Défauts ---------- */
$("btnLireDefauts").onclick = lireDefauts;
async function lireDefauts() {
  const el = $("listeDefauts");
  el.innerHTML = '<p class="vide">Lecture…</p>';
  try {
    const [memo, attente, perm] = await Promise.all([
      etat.obd.lireDefauts("03"),
      etat.obd.lireDefauts("07"),
      etat.obd.lireDefauts("0A").catch(() => []),
    ]);
    const tous = [
      ...memo.map((d) => ({ ...d, type: "Mémorisé", cls: "rouge" })),
      ...attente.map((d) => ({ ...d, type: "En attente", cls: "orange" })),
      ...perm.map((d) => ({ ...d, type: "Permanent", cls: "rouge" })),
    ];
    el.innerHTML = tous.length
      ? tous.map((d) => {
        const c = conseilsPour(d.code);
        const aide = c ? `<div class="conseils"><strong>Causes fréquentes</strong><ul>${c.causes.map((x) => `<li>${echap(x)}</li>`).join("")}</ul><strong>À faire</strong><ul>${c.actions.map((x) => `<li>${echap(x)}</li>`).join("")}</ul></div>` : "";
        return `<div class="defaut ${estDefautFAP(d.code) ? "fap" : ""}" onclick="this.classList.toggle('ouvert')"><code>${d.code}</code><span>${echap(libelleDefaut(d.code))}${estDefautFAP(d.code) ? " <span class='badge rouge'>FAP</span>" : ""}${c ? " <small>▸ pistes</small>" : ""}</span><span class="badge ${d.cls}">${d.type} · ${d.ecu}</span>${aide}</div>`;
      }).join("")
      : '<p class="vide">Aucun défaut enregistré.</p>';
    etat.derniersDefauts = tous;
    Historique.enregistrer({ vin: etat.vin, type: "Lecture des défauts", defauts: tous.map((d) => d.code), dp: etat.derniereValeurs.get(0x7a)?.valeur });
    const ai = await etat.obd.lireArretImage().catch(() => null);
    etat.arretImage = ai;
    $("arretImage").innerHTML = ai
      ? `<p>Défaut déclencheur : <code>${ai.code}</code></p><div class="mesures">${ai.valeurs.map((v) => `<span class="n">${v.nom}</span><span>${formater(v.valeur)} ${v.unite}</span>`).join("")}</div>`
      : '<p class="vide">Aucune donnée d\'arrêt sur image.</p>';
  } catch (e) {
    el.innerHTML = `<p class="message erreur">${echap(e.message)}</p>`;
  }
}

$("btnEffacerDefauts").onclick = async () => {
  const ok = await confirmer({
    titre: "Effacer les défauts ?",
    texte: "<p>Les codes défaut, l'arrêt sur image et l'état des tests antipollution seront effacés. Le voyant moteur s'éteindra, mais il se rallumera si la panne est toujours présente.</p><p>Contact mis, moteur à l'arrêt de préférence.</p>",
  });
  if (!ok) return;
  try {
    const r = await etat.obd.effacerDefauts();
    await lireDefauts();
    if (!r) $("listeDefauts").insertAdjacentHTML("afterbegin", '<p class="message erreur">Le calculateur n\'a pas confirmé l\'effacement.</p>');
  } catch (e) {
    $("listeDefauts").innerHTML = `<p class="message erreur">${echap(e.message)}</p>`;
  }
};

/* ---------- Données en direct ---------- */
function pidsDirect() {
  return [...PIDS_TABLEAU, ...PIDS_FAP].filter((p) => etat.pids.includes(p));
}
function construireJauges() {
  $("jauges").innerHTML = pidsDirect().map((p) => `
    <div class="jauge" id="j-${p}">
      <div class="t">${PIDS[p].nom}</div>
      <div class="v"><span>—</span><small>${PIDS[p].unite}</small></div>
      <div class="barre-j"><div style="width:0%"></div></div>
      <canvas width="220" height="36"></canvas>
    </div>`).join("");
}

$("btnDirect").onclick = () => {
  etat.direct = !etat.direct;
  $("btnDirect").textContent = etat.direct ? "Arrêter" : "Démarrer";
  $("btnDirect").className = etat.direct ? "secondaire" : "principal";
  if (etat.direct) boucleDirect();
};

async function boucleDirect() {
  const liste = pidsDirect();
  while (etat.direct && etat.obd) {
    const t0 = performance.now();
    try {
      const vals = await etat.obd.lirePids(liste);
      for (const v of vals) afficherValeur(v.pid, v.valeur);
    } catch (e) {
      journal("!", e.message);
    }
    $("frequence").textContent = `${(1000 / (performance.now() - t0)).toFixed(1)} actualisations/s`;
    await new Promise((r) => setTimeout(r, 100));
  }
}

function afficherValeur(pid, valeur) {
  if (typeof valeur !== "number") return;
  etat.derniereValeurs.set(pid, { valeur, t: Date.now() });
  const h = etat.historique.get(pid) || [];
  h.push(valeur);
  if (h.length > 120) h.shift();
  etat.historique.set(pid, h);
  const el = $(`j-${pid}`);
  if (!el) return;
  const def = PIDS[pid];
  el.querySelector(".v span").textContent = formater(valeur);
  if (def.max !== undefined) {
    const pct = Math.max(0, Math.min(100, ((valeur - (def.min || 0)) / (def.max - (def.min || 0))) * 100));
    el.querySelector(".barre-j div").style.width = `${pct}%`;
  }
  tracer(el.querySelector("canvas"), h);
}

function tracer(c, h) {
  const g = c.getContext("2d");
  g.clearRect(0, 0, c.width, c.height);
  if (h.length < 2) return;
  const min = Math.min(...h), max = Math.max(...h), plage = max - min || 1;
  g.strokeStyle = "#3d8bfd";
  g.lineWidth = 1.5;
  g.beginPath();
  h.forEach((v, i) => {
    const x = (i / (h.length - 1)) * c.width;
    const y = c.height - 2 - ((v - min) / plage) * (c.height - 4);
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  });
  g.stroke();
}

/* ---------- FAP ---------- */
$("btnLireFAP").onclick = lireFAP;

async function lireFAP() {
  const lignes = [];
  let dp = null;
  let tFap = null;
  for (const pid of PIDS_FAP.filter((p) => etat.pids.includes(p))) {
    const r = await etat.obd.lirePid(pid).catch(() => null);
    if (r?.valeur == null) continue;
    if (pid === 0x7a) dp = r.valeur;
    if (pid === 0x7c) tFap = r.valeur;
    afficherValeur(pid, r.valeur);
    lignes.push(`<span class="n">${PIDS[pid].nom}</span><span>${formater(r.valeur)} ${PIDS[pid].unite}</span>`);
  }
  // Mesures constructeur Fiat
  if ($("marque").value === "fiat") {
    const client = await clientMoteur();
    const mesures = client ? await lireMesuresFAP(client) : FIAT.mesuresFAP.map((m) => ({ ...m, valeur: null, etat: "non configurée" }));
    for (const m of mesures) {
      lignes.push(m.valeur != null
        ? `<span class="n">${m.nom}</span><span>${formater(m.valeur)} ${m.unite}</span>`
        : `<span class="n">${m.nom}</span><span class="nc">${m.etat === "non configurée" ? "à configurer (Fiat)" : echap(m.etat)}</span>`);
    }
  }
  $("mesuresFAP").innerHTML = lignes.join("") || '<p class="vide">Ce véhicule ne communique pas de mesures FAP en OBD générique.</p>';

  // Visuel + interprétation au ralenti (repères indicatifs, varient selon moteur et débit d'air)
  if (dp != null) {
    $("fapChiffre").textContent = `${formater(dp)} kPa`;
    $("fapLegende").textContent = "Pression différentielle";
    const pct = Math.max(0, Math.min(100, (dp / 8) * 100));
    $("fapRemplissage").style.height = `${pct}%`;
    const regime = etat.derniereValeurs.get(0x0c)?.valeur;
    const ralenti = regime == null || regime < 1100;
    let diag;
    if (!ralenti) diag = "Mesure faite hors ralenti : refaites la lecture moteur au ralenti pour l'interpréter.";
    else if (dp < 0.3) diag = "Pression très basse au ralenti : FAP percé/vidé ou capteur de pression différentielle (ou ses durites) défaillant.";
    else if (dp < 2) diag = "Pression normale au ralenti : FAP peu chargé.";
    else if (dp < 5) diag = "FAP chargé : une régénération en roulant (20 min à 2 500–3 000 tr/min sur voie rapide) est conseillée.";
    else diag = "FAP fortement chargé : régénération nécessaire. Vérifiez d'abord les durites et le capteur de pression différentielle.";
    $("diagFAP").textContent = diag + (tFap != null ? ` Température entrée FAP : ${formater(tFap)} °C.` : "");
  } else {
    $("fapChiffre").textContent = "—";
    $("diagFAP").textContent = "";
  }
  actualiserConditions();
}

async function clientMoteur() {
  if (etat.clientMoteur) return etat.clientMoteur;
  try {
    const id = await identifierMoteur(etat.elm);
    if (id.length) etat.clientMoteur = id[0].client;
  } catch (e) { journal("!", e.message); }
  return etat.clientMoteur;
}

/* Conditions de régénération (contrôles automatiques + cases à cocher) */
const C = FIAT.conditionsRegen;
function conditionsAuto() {
  const v = (pid) => etat.derniereValeurs.get(pid)?.valeur;
  const liste = [
    ["Moteur tournant au ralenti", v(0x0c), (x) => x >= C.regimeMin && x <= C.regimeMax, (x) => `${Math.round(x)} tr/min`],
    ["Véhicule à l'arrêt", v(0x0d), (x) => x <= C.vitesseMax, (x) => `${x} km/h`],
    [`Moteur chaud (≥ ${C.tempEauMin} °C)`, v(0x05), (x) => x >= C.tempEauMin, (x) => `${Math.round(x)} °C`],
    [`Carburant ≥ ${C.carburantMin} %`, v(0x2f), (x) => x >= C.carburantMin, (x) => `${Math.round(x)} %`],
    ["Aucun défaut de pression d'huile (P0520 à P0524)", (etat.derniersDefauts || []).map((d) => d.code || d).filter((c) => /^P052[0-4]/.test(c)).join(", ") || (etat.derniersDefauts ? "aucun" : null), (x) => x === "aucun", (x) => x === "aucun" ? "aucun" : `présent : ${x}`],
    [`Tension ≥ ${C.tensionMin} V`, etat.tension, (x) => x >= C.tensionMin, (x) => `${x.toFixed(1)} V`, true],
  ];
  // facultatif : la valise Autocom ne mesure pas la tension, on ne bloque pas dessus
  return liste.map(([nom, val, test, fmt, facultatif]) => ({ nom, ok: val == null ? (facultatif ? true : null) : test(val), texte: val == null ? (facultatif ? "non mesurable avec cette valise" : "inconnu") : fmt(val) }));
}

function actualiserConditions() {
  if (etat.regenEnCours || Date.now() - (etat.finRegen || 0) < 120000) return; // le suivi de régénération gère ses propres messages
  const auto = conditionsAuto();
  $("conditionsAuto").innerHTML = auto.map((c) => `<li><span class="icone ${c.ok === true ? "ok" : c.ok === false ? "ko" : "inc"}">${c.ok === true ? "✔" : c.ok === false ? "✖" : "?"}</span>${c.nom} <small>(${c.texte})</small></li>`).join("");
  const manuelles = [...document.querySelectorAll("#conditionsManuelles input")].every((i) => i.checked);
  const r = FIAT.routines.regenerationForcee;
  const pret = auto.every((c) => c.ok === true) && manuelles && !etat.regenEnCours;
  $("btnRegen").disabled = !pret || !r.verifie || $("marque").value !== "fiat";
  if (!r.verifie) {
    message("msgRegen", "Commande de régénération Fiat pas encore validée pour votre calculateur : bouton désactivé par sécurité. Elle sera activée une fois la commande confirmée sur votre voiture.", "");
  } else if (!pret) {
    message("msgRegen", "Toutes les conditions doivent être vertes et cochées. Lisez les « Défauts » puis lancez « Données en direct » pour les mesurer.");
  } else message("msgRegen", "Conditions réunies.", "ok");
}
document.querySelectorAll("#conditionsManuelles input").forEach((i) => (i.onchange = actualiserConditions));
setInterval(() => { if ($("page-fap").classList.contains("actif")) actualiserConditions(); }, 2000);

$("btnRegen").onclick = async () => {
  const r = FIAT.routines.regenerationForcee;
  const ok = await confirmer({
    titre: etat.simulation ? "SIMULATION : lancer une régénération fictive ?" : "Lancer la régénération forcée ?",
    texte: `<p>Le moteur va monter en régime et l'échappement dépassera 600 °C pendant environ ${r.dureeMinutes} minutes.</p>
      <ul><li>Ne touchez pas l'échappement et restez à proximité.</li><li>N'éteignez pas le moteur pendant l'opération.</li><li>Le bouton « Arrêter » interrompt la régénération à tout moment.</li></ul>`,
    mot: "REGENERER",
  });
  if (!ok) return;
  await lancerRegeneration();
};

async function lancerRegeneration() {
  const r = FIAT.routines.regenerationForcee;
  if (!r.verifie || r.routine == null) return; // garde-fou supplémentaire
  const client = await clientMoteur();
  if (!client) { message("msgRegen", "Calculateur moteur injoignable.", "erreur"); return; }
  etat.regenEnCours = true;
  $("suiviRegen").hidden = false;
  const debut = Date.now();
  let accepte = false, termine = false;
  try {
    await client.sessionDiagnostic(r.session);
    try {
      await client.routine(0x01, r.routine, r.parametres || []);
    } catch (e) {
      if (e.code === 0x22) throw new Error("le calculateur refuse : conditions non remplies. Retirez les pieds des pédales (frein ET embrayage), moteur chaud au ralenti, défauts effacés, puis réessayez.");
      throw e;
    }
    accepte = true;
    message("msgRegen", etat.simulation ? "SIMULATION : régénération fictive, rien n'est envoyé à la voiture." : "Régénération lancée par le calculateur.", "ok");
    while (etat.regenEnCours) {
      await client.testeurPresent();
      if (r.didEtat) {
        const st = await client.lireDID(r.didEtat).catch(() => null);
        if (st && st[0] !== 1 && Date.now() - debut > 10000) { termine = true; message("msgRegen", etat.simulation ? "SIMULATION terminée." : "Régénération terminée selon le calculateur.", "ok"); break; }
      }
      const tEau = (await etat.obd.lirePid(0x05).catch(() => null))?.valeur;
      const tFap = (await etat.obd.lirePid(0x7c).catch(() => null))?.valeur;
      const min = Math.floor((Date.now() - debut) / 60000);
      const sec = Math.floor(((Date.now() - debut) / 1000) % 60);
      $("suiviTemps").textContent = `${min} min ${String(sec).padStart(2, "0")} s · eau ${tEau ?? "?"} °C · FAP ${tFap != null ? Math.round(tFap) : "?"} °C`;
      if ((tFap != null && tFap > C.tempFapAlarme) || (tEau != null && tEau > C.tempEauAlarme)) {
        message("msgRegen", "Température excessive : arrêt automatique de la régénération.", "erreur");
        break;
      }
      await new Promise((res) => setTimeout(res, 2000));
    }
  } catch (e) {
    message("msgRegen", `Régénération refusée ou interrompue : ${e.message}`, "erreur");
  } finally {
    if (accepte && !termine) {
      try { await client.routine(0x02, r.routine); }
      catch { message("msgRegen", "Le calculateur n'a pas accepté l'ordre d'arrêt : coupez le moteur pour interrompre la régénération.", "erreur"); }
    }
    etat.regenEnCours = false;
    $("suiviRegen").hidden = true;
    etat.finRegen = Date.now(); // garde le message final affiché 2 minutes
    if (termine) message("msgRegen", etat.simulation ? "SIMULATION terminée : aucune régénération réelle n'a eu lieu. Connectez-vous avec la valise Autocom pour la vraie." : "Régénération terminée selon le calculateur. Laissez tourner le moteur 2 minutes avant de le couper.", "ok");
    await etat.elm.definirAdressage(null);
  }
}
$("btnArretRegen").onclick = () => { etat.regenEnCours = false; };

/* Explorateur DID (lecture seule) */
$("btnExplorer").onclick = async () => {
  if ($("btnExplorer").textContent === "Arrêter") { etat.arretExplorer = true; return; }
  const debut = parseInt($("didDebut").value, 16), fin = parseInt($("didFin").value, 16);
  if (!(debut >= 0 && fin >= debut && fin - debut <= 0x0fff)) { $("resultatExplorer").textContent = "Plage invalide (4096 identifiants maximum)."; return; }
  const out = $("resultatExplorer");
  const client = await clientMoteur() || new ClientDiag(etat.elm, { tx: "7E0", rx: "7E8" });
  etat.arretExplorer = false;
  $("btnExplorer").textContent = "Arrêter";
  out.textContent = `Exploration ${hex4(debut)} → ${hex4(fin)} via ${client.adressage.tx}…\n`;
  let n = 0;
  await explorerDID(client, debut, fin, ({ did, octets }) => {
    n++;
    if (octets) out.textContent += `${hex4(did)} : ${octets.map(hex2).join(" ")}\n`;
  }, () => etat.arretExplorer);
  out.textContent += `Terminé (${n} identifiants interrogés).`;
  $("btnExplorer").textContent = "Explorer";
  await etat.elm.definirAdressage(null);
};

/* ---------- Véhicule ---------- */
$("btnIdent").onclick = async () => {
  const lignes = [];
  const vin = await etat.obd.lireVIN().catch(() => null);
  lignes.push(["VIN (OBD)", vin || "—"]);
  for (const n of await etat.obd.lireNomsCalculateurs().catch(() => [])) lignes.push([`Nom calculateur ${n.ecu}`, n.nom]);
  for (const c of await etat.obd.lireCalibrations().catch(() => [])) lignes.push([`Calibration ${c.ecu}`, c.cal]);
  if ($("marque").value === "fiat") {
    const id = await identifierMoteur(etat.elm).catch(() => []);
    for (const i of id) for (const ch of i.champs) lignes.push([`Moteur Fiat · ${ch.nom} (${i.adressage})`, ch.valeur]);
    if (!id.length) lignes.push(["Moteur Fiat (diagnostic constructeur)", "pas de réponse"]);
  }
  $("tableIdent").innerHTML = lignes.map(([a, b]) => `<tr><td>${echap(a)}</td><td>${echap(b)}</td></tr>`).join("");
};

/* ---------- Utilitaires ---------- */
function confirmer({ titre, texte, mot }) {
  const d = $("dlgConfirmation");
  $("dlgTitre").textContent = titre;
  $("dlgTexte").innerHTML = texte;
  $("dlgSaisieBloc").hidden = !mot;
  $("dlgMot").textContent = mot || "";
  $("dlgSaisie").value = "";
  $("dlgOk").disabled = !!mot;
  $("dlgSaisie").oninput = () => { $("dlgOk").disabled = $("dlgSaisie").value.trim().toUpperCase() !== mot; };
  d.showModal();
  return new Promise((res) => { d.onclose = () => res(d.returnValue === "ok"); });
}

function formater(v) {
  if (typeof v !== "number") return String(v);
  return Math.abs(v) >= 100 ? Math.round(v).toLocaleString("fr-FR") : v.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
}
function hex4(n) { return n.toString(16).toUpperCase().padStart(4, "0"); }
function echap(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]); }

if (!LiaisonWebSerial.disponible()) {
  document.querySelector('input[value="serie"]').closest(".option").querySelector("small").textContent =
    "Nécessite Microsoft Edge ou Google Chrome";
}

/* ---------- Tests antipollution ---------- */
$("btnMoniteurs").onclick = async () => {
  const r = await etat.obd.lirePid(0x01).catch(() => null);
  if (!r) { $("moniteurs").innerHTML = '<p class="vide">Non communiqué par le véhicule.</p>'; return; }
  const m = decoderMoniteurs(r.brut);
  etat.moniteurs = m;
  $("moniteurs").innerHTML = `<div class="bandeau ${m.prets ? "ok" : "ko"}">${m.prets ? "✔ Tous les tests disponibles sont terminés : le véhicule est prêt pour le contrôle antipollution." : "⚠ Certains tests ne sont pas terminés (fréquent après un effacement des défauts ou une batterie débranchée). Roulez 20 à 50 km en conditions variées puis relisez."}</div>
    <div class="moniteurs">${m.moniteurs.map((x) => `<span class="${x.termine ? "ok" : "ko"}">${x.termine ? "✔" : "…"} ${x.nom}</span>`).join("")}</div>`;
};

/* ---------- Calculateurs ---------- */
$("btnScan").onclick = async () => {
  if (etat.scanEnCours) { etat.arretScan = true; return; }
  etat.scanEnCours = true;
  etat.arretScan = false;
  $("btnScan").textContent = "Arrêter";
  $("scanProgression").hidden = false;
  const liste = $("listeCalculateurs");
  liste.innerHTML = "";
  etat.calculateurs = [];
  try {
    await scannerCalculateurs(etat.elm, {
      complet: $("scanComplet").checked,
      arret: () => etat.arretScan,
      rapport: ({ progression, trouve }) => {
        if (progression) $("scanProgression").firstElementChild.style.width = `${Math.round(progression * 100)}%`;
        if (trouve) { etat.calculateurs.push(trouve); liste.insertAdjacentHTML("beforeend", carteCalculateur(trouve)); }
      },
    });
    if (!etat.calculateurs.length) liste.innerHTML = '<p class="vide">Aucun calculateur n\'a répondu au diagnostic constructeur.</p>';
    Historique.enregistrer({ vin: etat.vin, type: "Balayage calculateurs", defauts: etat.calculateurs.flatMap((c) => c.defauts.map((d) => `${c.nom} : ${d.code}`)) });
  } catch (e) {
    liste.innerHTML = `<p class="message erreur">${echap(e.message)}</p>`;
  } finally {
    etat.scanEnCours = false;
    $("btnScan").textContent = "Rechercher les calculateurs";
    $("scanProgression").hidden = true;
  }
};

function carteCalculateur(c) {
  const nom = c.ident["Nom du système"] ? `${c.nom} · ${c.ident["Nom du système"]}` : c.nom;
  return `<div class="calc ${c.defauts.length ? "avec-defauts" : ""}">
    <h3>${echap(nom)}</h3>
    <div class="adr">Adresse ${c.tx}</div>
    <div class="mesures">${Object.entries(c.ident).map(([k, v]) => `<span class="n">${echap(k)}</span><span>${echap(v)}</span>`).join("")}</div>
    ${c.defauts.length
      ? `<strong>${c.defauts.length} défaut(s)</strong><ul>${c.defauts.map((d) => `<li><code>${d.code}</code> ${echap(libelleDefaut(d.code.slice(0, 5)))}</li>`).join("")}</ul>`
      : c.erreurDefauts ? `<small>Défauts non lisibles : ${echap(c.erreurDefauts)}</small>` : '<span class="ok-texte">Aucun défaut</span>'}
  </div>`;
}

/* ---------- VIN ---------- */
$("btnVIN").onclick = () => {
  const vin = $("vinSaisie").value.trim().toUpperCase() || etat.vin || "";
  const d = decoderVIN(vin);
  $("tableVIN").innerHTML = d
    ? [["Constructeur", d.constructeur || `inconnu (${d.wmi})`], ["Pays", d.pays || "—"], ["Code modèle / version", d.descripteur], ["Année (indicative)", d.annee || "non codée"], ["Usine", d.usine], ["N° de série", d.serie]]
      .map(([a, b]) => `<tr><td>${a}</td><td>${echap(b)}</td></tr>`).join("")
    : '<tr><td colspan="2">Le VIN doit faire 17 caractères.</td></tr>';
};

/* ---------- Rapport ---------- */
$("btnRapport").onclick = () => {
  try {
    genererRapport({
      vin: etat.vin,
      protocole: $("infoProtocole").textContent,
      tension: etat.tension,
      defauts: etat.derniersDefauts,
      moniteurs: etat.moniteurs,
      arretImage: etat.arretImage,
      calculateurs: etat.calculateurs,
      fap: PIDS_FAP.filter((p) => etat.derniereValeurs.has(p)).map((p) => ({ nom: PIDS[p].nom, valeur: formater(etat.derniereValeurs.get(p).valeur), unite: PIDS[p].unite })),
    });
  } catch (e) { alert(e.message); }
};

/* ---------- Historique ---------- */
function afficherHistorique() {
  const h = Historique.lire();
  $("listeHistorique").innerHTML = h.length
    ? h.map((x) => `<div class="histo"><span class="date">${new Date(x.date).toLocaleString("fr-FR")}</span><span><b>${echap(x.type)}</b> · ${echap(x.vin || "VIN inconnu")}${x.dp != null ? ` · FAP ${formater(x.dp)} kPa` : ""}<br>${x.defauts?.length ? x.defauts.map(echap).join(", ") : "aucun défaut"}</span></div>`).join("")
    : '<p class="vide">Aucun diagnostic enregistré pour l\'instant.</p>';
}
$("btnViderHistorique").onclick = async () => {
  if (await confirmer({ titre: "Effacer l'historique ?", texte: "<p>Tout l'historique des diagnostics enregistré sur ce PC sera supprimé.</p>" })) { Historique.vider(); afficherHistorique(); }
};

/* ---------- Valise Autocom ---------- */
// Sur PC : pont USB du serveur local. Sans serveur (téléphone Android + câble OTG) : WebUSB direct.
let valiseWebUSB = null;
let modePont = null;
// Détecté dès l'ouverture : sur téléphone, la demande d'autorisation USB doit partir tout de suite au clic.
const detectionPont = pontDisponible().then((v) => (modePont = v));
async function valiseActive() {
  if (modePont === null) await detectionPont;
  if (modePont) return PontAutocom;
  if (!ValiseWebUSB.disponible()) throw new Error("Ce navigateur ne gère pas l'USB direct. Utilisez Chrome sur Android, ou Edge/Chrome sur PC.");
  valiseWebUSB ??= new ValiseWebUSB();
  if (!valiseWebUSB.dev) await valiseWebUSB.autoriser(); // fenêtre « autoriser la valise » de Chrome
  return valiseWebUSB;
}
$("valiseBaud").innerHTML = VITESSES.map((v) => `<option value="${v}" ${v === 38400 ? "selected" : ""}>${v.toLocaleString("fr-FR")}</option>`).join("");
const consoleValise = (t) => { const c = $("consoleValise"); c.textContent += t + "\n"; c.scrollTop = c.scrollHeight; };

async function etatValise() {
  try {
    const r = await (await valiseActive()).etat();
    if (!r.presente) {
      $("etatValise").innerHTML = '<span class="n">État</span><span>Non détectée en USB</span>';
      $("conseilValise").textContent = "Branchez la valise en USB. Si elle est branchée, vérifiez que le pilote « WinUsb Device » lui est associé dans le Gestionnaire de périphériques.";
      return;
    }
    $("etatValise").innerHTML = [
      ["État", r.erreur ? `Erreur : ${r.erreur}` : "Détectée en USB"],
      ["Modèle", r.identite?.produit || "—"],
      ["N° de série", r.identite?.serie || "—"],
      ["Puce USB", `FTDI (révision ${r.bcdDevice})`],
      ["Alimentation véhicule", r.alimentee ? "présente" : "absente"],
    ].map(([a, b]) => `<span class="n">${a}</span><span>${echap(b)}</span>`).join("");
    $("conseilValise").textContent = r.alimentee
      ? "La valise est alimentée : l'analyse peut être lancée."
      : "La valise n'est pas alimentée : branchez-la sur la prise OBD du véhicule et mettez le contact.";
    document.querySelector('input[value="autocom"]').closest(".option").querySelector("small").textContent =
      r.alimentee ? "Détectée et alimentée : prête." : "Détectée en USB, en attente du branchement sur le véhicule.";
  } catch (e) {
    $("etatValise").innerHTML = `<span class="n">État</span><span>${echap(e.message)}</span>`;
  }
}
$("btnEtatValise").onclick = etatValise;

$("btnValiseEnvoyer").onclick = async () => {
  try {
    await (await valiseActive()).ouvrir(Number($("valiseBaud").value));
    const r = await (await valiseActive()).echanger($("valiseHex").value, 1000);
    consoleValise(`→ ${r.envoye}\n← ${r.recu || "(rien)"} ${r.texte ? `| ${r.texte}` : ""}`);
  } catch (e) { consoleValise(`! ${e.message}`); }
};
$("btnValiseEcouter").onclick = async () => {
  try {
    await (await valiseActive()).ouvrir(Number($("valiseBaud").value));
    const r = await (await valiseActive()).echanger("", 2000);
    consoleValise(`(écoute 2 s) ← ${r.recu || "(rien)"} ${r.texte ? `| ${r.texte}` : ""}`);
  } catch (e) { consoleValise(`! ${e.message}`); }
};
$("btnBalayage").onclick = async () => {
  if (etat.balayage) { etat.arretBalayage = true; return; }
  etat.balayage = true; etat.arretBalayage = false;
  $("btnBalayage").textContent = "Arrêter";
  consoleValise("Analyse automatique…");
  try {
    const t = await balayer(consoleValise, () => etat.arretBalayage, await valiseActive());
    consoleValise(t.length ? `${t.length} réponse(s) obtenue(s).` : "Aucune réponse. La valise est-elle branchée sur le véhicule, contact mis ?");
  } catch (e) { consoleValise(`! ${e.message}`); }
  etat.balayage = false;
  $("btnBalayage").textContent = "Lancer l'analyse";
};

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

/* Mesures relevées sur le logiciel d'origine (lecture seule, valeurs brutes) */
$("btnReleves").onclick = async () => {
  const out = $("resultatExplorer");
  const client = new ClientDiag(etat.elm, { tx: "7E0", rx: "7E8" });
  out.textContent = "Lecture des mesures moteur relevées sur le logiciel d'origine…\n";
  for (const did of DIDS_RELEVES_MOTEUR) {
    try {
      const o = await client.lireDID(did);
      const u16 = o.length >= 2 ? ` · 16 bits : ${(o[0] << 8) | o[1]}` : "";
      out.textContent += `${hex4(did)} : ${o.map(hex2).join(" ")}  (octet 1 : ${o[0]}${u16})\n`;
    } catch (e) {
      out.textContent += `${hex4(did)} : ${e.message}\n`;
    }
    out.scrollTop = out.scrollHeight;
  }
  await etat.elm.definirAdressage(null);
  out.textContent += "Terminé.";
};
