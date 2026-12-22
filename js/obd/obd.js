// Services OBD-II / EOBD génériques (SAE J1979), indépendants de l'interface utilisée.
import { PIDS } from "./pids.js";

export class ServiceOBD {
  /** @param {import("../transport/elm327.js").Elm327} interfaceDiag */
  constructor(interfaceDiag) {
    this.i = interfaceDiag;
    this.pidsSupportes = new Set();
  }

  async detecterPids() {
    this.pidsSupportes.clear();
    for (const base of [0x00, 0x20, 0x40, 0x60, 0x80, 0xa0]) {
      if (base && !this.pidsSupportes.has(base)) break;
      const rep = await this.i.requete(`01${hex2(base)}`);
      for (const { octets } of rep) {
        if (octets[0] !== 0x41 || octets[1] !== base) continue;
        const masque = octets.slice(2, 6);
        masque.forEach((oct, k) => {
          for (let b = 0; b < 8; b++) if (oct & (0x80 >> b)) this.pidsSupportes.add(base + k * 8 + b + 1);
        });
      }
    }
    return [...this.pidsSupportes].sort((a, b) => a - b);
  }

  /** Lit un PID mode 01. Renvoie { pid, valeur, brut, ecu } ou null. */
  async lirePid(pid) {
    const rep = await this.i.requete(`01${hex2(pid)}`);
    const r = rep.find((x) => x.octets[0] === 0x41 && x.octets[1] === pid);
    if (!r) return null;
    const def = PIDS[pid];
    const donnees = r.octets.slice(2);
    return { pid, ecu: r.ecu, brut: donnees, valeur: def ? def.f(donnees) : null };
  }

  /** Lit plusieurs PID en une requête (jusqu'à 6 en CAN), plus rapide pour les données en direct. */
  async lirePids(liste) {
    if (!this.i.estCAN || liste.length === 1) {
      const res = [];
      for (const p of liste) { const v = await this.lirePid(p); if (v) res.push(v); }
      return res;
    }
    const res = [];
    for (let k = 0; k < liste.length; k += 6) {
      const lot = liste.slice(k, k + 6);
      const rep = await this.i.requete(`01${lot.map(hex2).join("")}`);
      for (const { ecu, octets } of rep) {
        if (octets[0] !== 0x41) continue;
        let j = 1;
        while (j < octets.length) {
          const pid = octets[j];
          const def = PIDS[pid];
          const taille = TAILLES[pid];
          if (!taille) break;
          const donnees = octets.slice(j + 1, j + 1 + taille);
          res.push({ pid, ecu, brut: donnees, valeur: def ? def.f(donnees) : null });
          j += 1 + taille;
        }
      }
    }
    return res;
  }

  async etat() {
    const r = await this.lirePid(0x01);
    return r?.valeur ?? null;
  }

  /** Mode 03 (mémorisés), 07 (en attente), 0A (permanents). */
  async lireDefauts(mode = "03") {
    const rep = await this.i.requete(mode);
    const attendu = parseInt(mode, 16) + 0x40;
    const codes = [];
    for (const { ecu, octets } of rep) {
      if (octets[0] !== attendu) continue;
      // En CAN, l'octet 1 donne le nombre de défauts ; sinon les paires suivent directement.
      const debut = this.i.estCAN ? 2 : 1;
      for (let j = debut; j + 1 < octets.length; j += 2) {
        const a = octets[j];
        const b = octets[j + 1];
        if (a === 0 && b === 0) continue;
        codes.push({ code: decoderDTC(a, b), ecu });
      }
    }
    // dédoublonnage (plusieurs calculateurs peuvent remonter le même code)
    const vus = new Set();
    return codes.filter((c) => (vus.has(c.code + c.ecu) ? false : vus.add(c.code + c.ecu)));
  }

  /** Mode 04 : efface les défauts et les données d'arrêt sur image. */
  async effacerDefauts() {
    const rep = await this.i.requete("04", { delai: 10000 });
    return rep.some((r) => r.octets[0] === 0x44);
  }

  /** Mode 02 : arrêt sur image (données figées au moment du défaut). */
  async lireArretImage() {
    const dtc = await this.i.requete("020200");
    const r = dtc.find((x) => x.octets[0] === 0x42);
    if (!r || (r.octets[3] === 0 && r.octets[4] === 0)) return null;
    const resultat = { code: decoderDTC(r.octets[3], r.octets[4]), valeurs: [] };
    for (const pid of [0x04, 0x05, 0x0b, 0x0c, 0x0d, 0x0f, 0x10, 0x11, 0x23, 0x42]) {
      const rep = await this.i.requete(`02${hex2(pid)}00`);
      const x = rep.find((y) => y.octets[0] === 0x42 && y.octets[1] === pid);
      if (x && PIDS[pid]) resultat.valeurs.push({ pid, nom: PIDS[pid].nom, unite: PIDS[pid].unite, valeur: PIDS[pid].f(x.octets.slice(3)) });
    }
    return resultat;
  }

  /** Mode 09 : VIN (numéro de châssis). */
  async lireVIN() {
    const rep = await this.i.requete("0902", { delai: 6000 });
    let octets = [];
    for (const r of rep) {
      if (r.octets[0] !== 0x49 || r.octets[1] !== 0x02) continue;
      if (this.i.estCAN) octets = r.octets.slice(3);
      else octets.push(...r.octets.slice(3)); // K-Line : 4 caractères par message
    }
    const vin = String.fromCharCode(...octets.filter((c) => c >= 0x20 && c < 0x7f)).trim();
    return vin.length >= 11 ? vin.slice(-17) : null;
  }

  /** Mode 09 PID 0A : nom des calculateurs. */
  async lireNomsCalculateurs() {
    const rep = await this.i.requete("090A", { delai: 6000 });
    return rep.filter((r) => r.octets[0] === 0x49 && r.octets[1] === 0x0a).map((r) => ({
      ecu: r.ecu,
      nom: String.fromCharCode(...r.octets.slice(3).filter((c) => c >= 0x20 && c < 0x7f)).replace(/-/g, " ").trim(),
    }));
  }

  /** Mode 09 PID 04 : identifiants de calibration. */
  async lireCalibrations() {
    const rep = await this.i.requete("0904", { delai: 6000 });
    return rep.filter((r) => r.octets[0] === 0x49 && r.octets[1] === 0x04).map((r) => ({
      ecu: r.ecu,
      cal: String.fromCharCode(...r.octets.slice(3).filter((c) => c >= 0x20 && c < 0x7f)).trim(),
    }));
  }
}

const TAILLES = {
  0x01: 4, 0x04: 1, 0x05: 1, 0x0b: 1, 0x0c: 2, 0x0d: 1, 0x0f: 1, 0x10: 2, 0x11: 1, 0x1f: 2, 0x21: 2,
  0x23: 2, 0x2c: 1, 0x2f: 1, 0x31: 2, 0x33: 1, 0x42: 2, 0x46: 1, 0x49: 1, 0x5c: 1, 0x5e: 2,
  0x7a: 7, 0x7b: 7, 0x7c: 9,
};

export function decoderDTC(a, b) {
  const lettre = "PCBU"[a >> 6];
  return `${lettre}${(a >> 4) & 0x03}${(a & 0x0f).toString(16)}${(b >> 4).toString(16)}${(b & 0x0f).toString(16)}`.toUpperCase();
}

export function hex2(n) {
  return n.toString(16).toUpperCase().padStart(2, "0");
}
