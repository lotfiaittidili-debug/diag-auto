// Balayage des calculateurs présents sur le réseau CAN (lecture seule).
// Pour chaque adresse : présence (Tester Present), identification, et défauts constructeur.

import { ClientDiag, asciiDe, ErreurNegative } from "./uds.js";
import { hex2 } from "./obd.js";

/** Adresses OBD standard (CAN 11 bits). */
const ADRESSES_11 = [
  { tx: "7E0", rx: "7E8", nom: "Moteur" },
  { tx: "7E1", rx: "7E9", nom: "Boîte de vitesses" },
  { tx: "7E2", rx: "7EA", nom: "Calculateur 7E2" },
  { tx: "7E3", rx: "7EB", nom: "Calculateur 7E3" },
  { tx: "7E4", rx: "7EC", nom: "Calculateur 7E4" },
  { tx: "7E5", rx: "7ED", nom: "Calculateur 7E5" },
  { tx: "7E6", rx: "7EE", nom: "Calculateur 7E6" },
  { tx: "7E7", rx: "7EF", nom: "Calculateur 7E7" },
  // Adresses relevées sur le logiciel d'origine (plateforme Fiat/Chrysler, ex. Freemont) :
  // les noms exacts sont lus dans chaque calculateur lors du balayage.
  { tx: "747", rx: "4C7", nom: "Calculateur 747" },
  { tx: "742", rx: "4C2", nom: "Calculateur 742" },
  { tx: "744", rx: "4C4", nom: "Calculateur 744", session: [0x10, 0x92] },
  { tx: "620", rx: "504", nom: "Calculateur 620" },
  { tx: "762", rx: "4E2", nom: "Calculateur 762" },
  { tx: "743", rx: "4C3", nom: "Calculateur 743" },
];

/**
 * Adresses CAN 29 bits (18DA<cible><source>). Les noms sont des repères habituels
 * pour Fiat ; ils sont confirmés par l'identification lue dans chaque calculateur.
 */
const ADRESSES_29_RAPIDE = [
  [0x10, "Moteur"], [0x18, "Boîte de vitesses"], [0x28, "ABS / ESP"], [0x2a, "Direction assistée"],
  [0x40, "Boîtier de servitude (Body Computer)"], [0x58, "Airbag"], [0x60, "Combiné d'instruments"],
  [0x68, "Climatisation"], [0x70, "Autoradio / Multimédia"], [0x80, "Aide au stationnement"],
];

export function adresses29(complet = false) {
  const liste = complet ? Array.from({ length: 0xf0 }, (_, i) => [i, null]) : ADRESSES_29_RAPIDE;
  return liste.map(([a, nom]) => ({ tx: `18DA${hex2(a)}F1`, rx: `18DAF1${hex2(a)}`, nom: nom || `Adresse ${hex2(a)}` }));
}

/**
 * @param {import("../transport/elm327.js").Elm327} elm
 * @param {{complet?: boolean, rapport?: Function, arret?: Function}} o
 */
export async function scannerCalculateurs(elm, { complet = false, rapport = () => {}, arret = () => false } = {}) {
  if (!elm.estCAN) throw new Error("Le balayage des calculateurs nécessite un véhicule en CAN.");
  const cibles = elm.sans29 ? [...ADRESSES_11] : [...ADRESSES_11, ...adresses29(complet)];
  const trouves = [];
  await elm.delaiReponse(complet ? 60 : 120);
  try {
    for (let k = 0; k < cibles.length; k++) {
      if (arret()) break;
      const c = cibles[k];
      rapport({ progression: (k + 1) / cibles.length, cible: c });
      const client = new ClientDiag(elm, c);
      let present = false;
      try { await client.echanger([0x3e, 0x00], { delai: 1500 }); present = true; } catch (e) { present = e instanceof ErreurNegative; }
      if (!present) {
        // certains calculateurs ne répondent qu'à une lecture d'identification
        try { await client.echanger([0x22, 0xf1, 0x90], { delai: 1500 }); present = true; } catch (e) { present = e instanceof ErreurNegative; }
      }
      if (!present) continue;
      const fiche = { ...c, ident: {}, defauts: [], erreurDefauts: null };
      for (const [did, nom] of [[0xf187, "Référence"], [0xf18c, "N° de série"], [0xf195, "Logiciel"], [0xf197, "Nom du système"], [0xf190, "VIN"]]) {
        try { const v = asciiDe(await client.lireDID(did)); if (v) fiche.ident[nom] = v; } catch { /* non pris en charge */ }
      }
      if (!Object.keys(fiche.ident).length) {
        for (const [opt, nom] of [[0x87, "Référence"], [0x91, "Matériel"], [0x94, "Logiciel"]]) {
          try { const v = asciiDe(await client.lireIdentKWP(opt)); if (v) fiche.ident[nom] = v; } catch { /* idem */ }
        }
      }
      try {
        fiche.defauts = await client.lireDefautsUDS(0x09); // défauts confirmés ou actifs
      } catch (e) {
        // repli KWP2000 : 18 02 FF 00 (ReadDTCByStatus)
        try {
          const r = await client.echanger([0x18, 0x02, 0xff, 0x00], { delai: 4000 });
          for (let j = 2; j + 2 < r.length; j += 3) {
            const a = r[j], b = r[j + 1];
            fiche.defauts.push({ code: `${"PCBU"[a >> 6]}${(a >> 4) & 3}${(a & 0x0f).toString(16)}${b.toString(16).padStart(2, "0")}`.toUpperCase(), statut: r[j + 2] });
          }
        } catch { fiche.erreurDefauts = e.message; }
      }
      // le moteur répond souvent à la fois en 11 et en 29 bits : on ne le garde qu'une fois
      const cle = JSON.stringify(fiche.ident);
      if (Object.keys(fiche.ident).length && trouves.some((t) => JSON.stringify(t.ident) === cle)) continue;
      trouves.push(fiche);
      rapport({ trouve: fiche });
    }
  } finally {
    await elm.definirAdressage(null);
  }
  return trouves;
}
