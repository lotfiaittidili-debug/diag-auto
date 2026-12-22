// Diagnostic constructeur : services UDS (ISO 14229) et KWP2000 (ISO 14230) sur CAN.
// Ces services servent aux modules marques (Fiat, etc.) pour lire les données propres
// au constructeur et lancer des routines (ex. régénération FAP).

import { hex2 } from "./obd.js";

export const REPONSES_NEGATIVES = {
  0x10: "Refus général",
  0x11: "Service non pris en charge",
  0x12: "Sous-fonction non prise en charge",
  0x13: "Longueur ou format de message incorrect",
  0x21: "Calculateur occupé, réessayer",
  0x22: "Conditions non remplies (moteur, température, vitesse…)",
  0x24: "Séquence de requêtes incorrecte",
  0x31: "Identifiant hors plage / non pris en charge",
  0x33: "Accès sécurisé refusé (déverrouillage nécessaire)",
  0x35: "Clé de sécurité invalide",
  0x36: "Trop de tentatives",
  0x37: "Délai obligatoire non écoulé",
  0x72: "Échec de programmation",
  0x78: "Réponse en attente",
  0x7e: "Sous-fonction non prise en charge dans cette session",
  0x7f: "Service non pris en charge dans cette session",
};

export class ErreurNegative extends Error {
  constructor(service, code) {
    super(`${REPONSES_NEGATIVES[code] || "Réponse négative"} (service ${hex2(service)}, code ${hex2(code)})`);
    this.service = service;
    this.code = code;
  }
}

export class ClientDiag {
  /**
   * @param {import("../transport/elm327.js").Elm327} interfaceDiag
   * @param {{tx:string, rx:string}} adressage
   */
  constructor(interfaceDiag, adressage) {
    this.i = interfaceDiag;
    this.adressage = adressage;
  }

  /** Envoie des octets, renvoie la réponse positive (octets) ou lève ErreurNegative. */
  async echanger(octets, { delai = 5000 } = {}) {
    await this.i.definirAdressage(this.adressage);
    const rep = await this.i.requete(octets.map(hex2).join(""), { delai });
    if (!rep.length) throw new Error("Pas de réponse du calculateur");
    const r = rep[0].octets;
    if (r[0] === 0x7f) throw new ErreurNegative(r[1], r[2]);
    if (r[0] !== octets[0] + 0x40) throw new Error("Réponse inattendue");
    return r;
  }

  sessionDiagnostic(type = 0x03) {
    return this.echanger([0x10, type]);
  }

  testeurPresent() {
    return this.echanger([0x3e, 0x00]).catch(() => null);
  }

  /** UDS 0x22 ReadDataByIdentifier : renvoie les octets de donnée (sans en-tête). */
  async lireDID(did) {
    const r = await this.echanger([0x22, did >> 8, did & 0xff]);
    return r.slice(3);
  }

  /** KWP 0x21 ReadDataByLocalIdentifier. */
  async lireLID(lid) {
    const r = await this.echanger([0x21, lid]);
    return r.slice(2);
  }

  /** KWP 0x1A ReadEcuIdentification. */
  async lireIdentKWP(option) {
    const r = await this.echanger([0x1a, option]);
    return r.slice(2);
  }

  /** UDS 0x31 RoutineControl (01 = démarrer, 02 = arrêter, 03 = résultat). */
  async routine(sousFonction, id, parametres = []) {
    const r = await this.echanger([0x31, sousFonction, id >> 8, id & 0xff, ...parametres], { delai: 10000 });
    return r.slice(4);
  }

  /** UDS 0x19 02 : défauts constructeur (code 3 octets + statut). */
  async lireDefautsUDS(masque = 0x0d) {
    const r = await this.echanger([0x19, 0x02, masque], { delai: 8000 });
    const res = [];
    for (let k = 3; k + 3 < r.length; k += 4) {
      res.push({ code: dtcUDS(r[k], r[k + 1], r[k + 2]), statut: r[k + 3] });
    }
    return res;
  }
}

/** Code UDS 3 octets -> « P2463-00 » (code SAE + type de panne). */
export function dtcUDS(a, b, c) {
  const lettre = "PCBU"[a >> 6];
  const base = `${lettre}${(a >> 4) & 3}${(a & 0x0f).toString(16)}${b.toString(16).padStart(2, "0")}`.toUpperCase();
  return `${base}-${hex2(c)}`;
}

export function asciiDe(octets) {
  return String.fromCharCode(...octets.filter((c) => c >= 0x20 && c < 0x7f)).trim();
}
