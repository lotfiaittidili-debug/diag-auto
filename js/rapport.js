// Rapport de diagnostic imprimable (Imprimer > Enregistrer au format PDF).
import { libelleDefaut, estDefautFAP } from "./obd/defauts-fr.js";
import { conseilsPour } from "./obd/conseils.js";
import { decoderVIN } from "./obd/vin.js";

const e = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/**
 * @param {object} d { vin, protocole, tension, defauts:[{code,type,ecu}], moniteurs, arretImage, calculateurs, fap:[{nom,valeur,unite}], notes }
 */
export function genererRapport(d) {
  const date = new Date().toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });
  const v = decoderVIN(d.vin);
  const lignesDefauts = (d.defauts || []).map((x) => {
    const c = conseilsPour(x.code);
    return `<tr class="${estDefautFAP(x.code) ? "fap" : ""}"><td><b>${e(x.code)}</b></td><td>${e(libelleDefaut(x.code))}${c ? `<div class="pistes">Pistes : ${e(c.causes.slice(0, 3).join(" ; "))}</div>` : ""}</td><td>${e(x.type)}</td></tr>`;
  }).join("");
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Rapport de diagnostic ${e(d.vin || "")}</title>
<style>
  body { font: 13px/1.45 "Segoe UI", Arial, sans-serif; color: #111; margin: 32px; }
  h1 { font-size: 22px; margin: 0; } h2 { font-size: 15px; border-bottom: 2px solid #3d8bfd; padding-bottom: 4px; margin-top: 26px; }
  .entete { display: flex; justify-content: space-between; align-items: end; border-bottom: 1px solid #ccc; padding-bottom: 10px; }
  table { width: 100%; border-collapse: collapse; } td, th { text-align: left; padding: 6px 8px; border-bottom: 1px solid #e3e3e3; vertical-align: top; }
  th { background: #f3f5f8; } tr.fap td:first-child { color: #c62828; }
  .pistes { color: #666; font-size: 12px; margin-top: 2px; }
  .grille { display: grid; grid-template-columns: 200px 1fr; gap: 4px 12px; }
  .ok { color: #1b8a4b; } .ko { color: #c77700; }
  .pied { margin-top: 36px; color: #777; font-size: 11px; }
  .bouton { position: fixed; top: 16px; right: 16px; padding: 8px 14px; background: #3d8bfd; color: #fff; border: 0; border-radius: 6px; cursor: pointer; }
  @media print { .bouton { display: none; } body { margin: 12mm; } }
</style></head><body>
<button class="bouton" onclick="print()">Imprimer / PDF</button>
<div class="entete"><div><h1>Rapport de diagnostic</h1><div>${e(date)}</div></div><div style="text-align:right">Diag Auto</div></div>

<h2>Véhicule</h2>
<div class="grille">
  <span>VIN</span><b>${e(d.vin || "non communiqué")}</b>
  ${v?.constructeur ? `<span>Constructeur</span><span>${e(v.constructeur)}${v.pays ? ` (${e(v.pays)})` : ""}</span>` : ""}
  ${v?.annee ? `<span>Année (indicative)</span><span>${v.annee}</span>` : ""}
  <span>Protocole</span><span>${e(d.protocole || "—")}</span>
  <span>Tension batterie</span><span>${d.tension ? `${d.tension.toFixed(1)} V` : "—"}</span>
</div>

<h2>Codes défaut moteur (OBD)</h2>
${lignesDefauts ? `<table><tr><th>Code</th><th>Description</th><th>État</th></tr>${lignesDefauts}</table>` : "<p>Aucun défaut lu (ou lecture non effectuée).</p>"}

${d.calculateurs?.length ? `<h2>Calculateurs</h2><table><tr><th>Calculateur</th><th>Identification</th><th>Défauts</th></tr>${d.calculateurs.map((c) => `<tr><td><b>${e(c.nom)}</b><div class="pistes">${e(c.tx)}</div></td><td>${Object.entries(c.ident).map(([k, val]) => `${e(k)} : ${e(val)}`).join("<br>")}</td><td>${c.defauts.length ? c.defauts.map((x) => `${e(x.code)} ${e(libelleDefaut(x.code.slice(0, 5)))}`).join("<br>") : "aucun"}</td></tr>`).join("")}</table>` : ""}

${d.moniteurs ? `<h2>Tests antipollution</h2><p class="${d.moniteurs.prets ? "ok" : "ko"}"><b>${d.moniteurs.prets ? "Tous les tests sont terminés." : "Certains tests ne sont pas terminés : rouler avant le contrôle technique."}</b></p><div class="grille">${d.moniteurs.moniteurs.map((m) => `<span>${e(m.nom)}</span><span class="${m.termine ? "ok" : "ko"}">${m.termine ? "terminé" : "non terminé"}</span>`).join("")}</div>` : ""}

${d.fap?.length ? `<h2>Filtre à particules</h2><div class="grille">${d.fap.map((m) => `<span>${e(m.nom)}</span><span>${e(m.valeur)} ${e(m.unite)}</span>`).join("")}</div>` : ""}

${d.arretImage ? `<h2>Arrêt sur image (${e(d.arretImage.code)})</h2><div class="grille">${d.arretImage.valeurs.map((x) => `<span>${e(x.nom)}</span><span>${typeof x.valeur === "number" ? x.valeur.toFixed(1) : e(x.valeur)} ${e(x.unite)}</span>`).join("")}</div>` : ""}

<div class="pied">Rapport généré par Diag Auto. Les pistes de diagnostic sont indicatives et doivent être confirmées par des contrôles.</div>
</body></html>`;
  const w = window.open("", "_blank");
  if (w) {
    w.document.write(html);
    w.document.close();
    return;
  }
  // Fenêtre bloquée : on télécharge le rapport en fichier HTML (ouvrable et imprimable).
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  a.download = `rapport-diagnostic-${(d.vin || "vehicule")}-${new Date().toISOString().slice(0, 10)}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
