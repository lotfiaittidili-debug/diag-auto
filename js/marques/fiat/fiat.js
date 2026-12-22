// Module marque : Fiat (groupe Fiat / Alfa Romeo / Lancia, moteurs MultiJet).
//
// IMPORTANT : les identifiants constructeur (DID / routines) de la régénération FAP Fiat
// ne sont pas publiés. On ne les invente pas : chaque mesure ou routine porte un champ
// `verifie`. Tant qu'il est à false, la fonction est affichée mais désactivée.
// Ils seront renseignés à partir des échanges observés sur la vraie voiture.

import { ClientDiag, asciiDe } from "../../obd/uds.js";

export const FIAT = {
  id: "fiat",
  nom: "Fiat / Alfa Romeo / Lancia",
  calculateurs: [
    {
      id: "moteur",
      nom: "Moteur (injection diesel MultiJet)",
      // Les Fiat récentes dialoguent en CAN 29 bits (adresse moteur 0x10, outil 0xF1).
      // Repli : adressage OBD standard 7E0/7E8.
      adressages: [
        { tx: "18DA10F1", rx: "18DAF110", libelle: "CAN 29 bits (diagnostic Fiat)" },
        { tx: "7E0", rx: "7E8", libelle: "CAN 11 bits (OBD)" },
      ],
    },
  ],

  /** Mesures FAP constructeur. Format : lecture UDS 0x22 (did) ou KWP 0x21 (lid). */
  mesuresFAP: [
    { id: "suie", nom: "Charge en suie (masse)", unite: "g", did: null, verifie: false, f: (o) => ((o[0] << 8) | o[1]) / 100 },
    { id: "suiePct", nom: "Colmatage FAP", unite: "%", did: null, verifie: false, f: (o) => o[0] },
    { id: "kmDerniereRegen", nom: "Distance depuis dernière régénération", unite: "km", did: null, verifie: false, f: (o) => (o[0] << 8) | o[1] },
    { id: "nbRegen", nom: "Nombre de régénérations", unite: "", did: null, verifie: false, f: (o) => (o[0] << 8) | o[1] },
    { id: "cendres", nom: "Cendres accumulées", unite: "g", did: null, verifie: false, f: (o) => ((o[0] << 8) | o[1]) / 100 },
  ],

  /** Routines (actions). Aucune n'est utilisable tant que `verifie` est false. */
  routines: {
    regenerationForcee: {
      nom: "Régénération forcée du FAP (à l'arrêt)",
      session: 0x03,
      // Relevé sur la Freemont 2.0 Multijet2 (929B5) le 21/12/2026, capture de l'ancien logiciel :
      // 31 01 03 14 09 → 71 01 03 14 (acceptée) ou 7F 31 22 (conditions non remplies : pédale enfoncée…).
      routine: 0x0314,
      parametres: [0x09],
      // Pendant la régénération, l'ancien logiciel interroge 22 18 E7 toutes les 2 s : 1 = en cours.
      didEtat: 0x18e7,
      verifie: true,
      dureeMinutes: 20,
    },
    reinitFAP: {
      nom: "Réinitialisation après remplacement du FAP",
      routine: null,
      verifie: false,
    },
  },

  /** Seuils de sécurité pour autoriser une régénération à l'arrêt. */
  conditionsRegen: {
    tempEauMin: 70, // °C
    carburantMin: 25, // %
    tensionMin: 12.0, // V (moteur tournant, devrait être > 13 V)
    regimeMin: 600,
    regimeMax: 1200,
    vitesseMax: 0,
    tempFapAlarme: 700, // °C : arrêt d'urgence au-delà
    tempEauAlarme: 110,
  },
};

/** Essaie de joindre le calculateur moteur et renvoie son identification (lecture seule). */
export async function identifierMoteur(interfaceDiag) {
  const resultats = [];
  for (const adr of FIAT.calculateurs[0].adressages) {
    if (!interfaceDiag.estCAN) break; // diagnostic constructeur sur K-Line : pas encore géré
    const client = new ClientDiag(interfaceDiag, adr);
    const infos = { adressage: adr.libelle, client, champs: [] };
    // UDS
    for (const [did, nom] of [[0xf190, "VIN"], [0xf187, "Référence pièce"], [0xf18c, "N° de série"], [0xf195, "Version logicielle"], [0xf194, "Version logiciel fournisseur"]]) {
      try { infos.champs.push({ nom, valeur: asciiDe(await client.lireDID(did)) }); } catch { /* non supporté */ }
    }
    // KWP2000 (anciens calculateurs Bosch EDC16 / Marelli)
    if (!infos.champs.length) {
      for (const [opt, nom] of [[0x90, "VIN"], [0x87, "Référence pièce"], [0x91, "Version matérielle"], [0x94, "Version logicielle"]]) {
        try { infos.champs.push({ nom, valeur: asciiDe(await client.lireIdentKWP(opt)) }); } catch { /* non supporté */ }
      }
    }
    if (infos.champs.length) resultats.push(infos);
    if (resultats.length) break;
  }
  await interfaceDiag.definirAdressage(null);
  return resultats;
}

/** Lit les mesures FAP constructeur vérifiées. Les non vérifiées sont renvoyées avec valeur null. */
export async function lireMesuresFAP(client) {
  const res = [];
  for (const m of FIAT.mesuresFAP) {
    if (!m.verifie || m.did == null) { res.push({ ...m, valeur: null, etat: "non configurée" }); continue; }
    try {
      res.push({ ...m, valeur: m.f(await client.lireDID(m.did)), etat: "ok" });
    } catch (e) {
      res.push({ ...m, valeur: null, etat: e.message });
    }
  }
  return res;
}

/**
 * Explorateur de DID en lecture seule : parcourt une plage d'identifiants 0x22 et note ceux
 * qui répondent. Sert à retrouver les mesures FAP sur un calculateur donné.
 */
export async function explorerDID(client, debut, fin, rapport = () => {}, arret = () => false) {
  const trouves = [];
  for (let did = debut; did <= fin; did++) {
    if (arret()) break;
    try {
      const o = await client.lireDID(did);
      trouves.push({ did, octets: o });
      rapport({ did, octets: o });
    } catch {
      rapport({ did, octets: null });
    }
  }
  return trouves;
}

/**
 * Identifiants de données lus par le logiciel d'origine sur le calculateur moteur (7E0/7E8)
 * pendant l'enregistrement du 21/12/2026. Leur signification exacte (suie, pression, températures…)
 * reste à associer en comparant avec l'écran de l'ancien logiciel.
 */
export const DIDS_RELEVES_MOTEUR = [
  0x0167, 0x0168, 0x016a, 0x0173, 0x0174, 0x02a1, 0x02a2, 0x02a3, 0x02a4, 0x02a5, 0x02c4, 0x02d5, 0x03bc,
  0x1000, 0x1002, 0x1003, 0x189c, 0x189f, 0x18ab, 0x18ac, 0x18ae, 0x18af, 0x18d0, 0x18de, 0x18e0, 0x18e2, 0x18e4,
  0x1903, 0x1904, 0x1905, 0x190a, 0x1924, 0x192e, 0x1935, 0x193a, 0x193c, 0x193d, 0x193f, 0x1941, 0x1944, 0x1946,
  0x1947, 0x194b, 0x194d, 0x1956, 0x1959, 0x3800, 0x3801, 0x3802, 0x3803, 0xd051, 0xd059, 0xd060, 0xd064, 0xd065,
];
