// Pilote ELM327 / STN (OBDLink) au-dessus d'une liaison texte (Web Serial ou simulateur).
// Gère l'initialisation, l'adressage des calculateurs, et le réassemblage ISO-TP
// des réponses multi-trames en CAN.

const ERREURS = [
  "NO DATA", "UNABLE TO CONNECT", "CAN ERROR", "BUS INIT", "BUS ERROR", "BUS BUSY",
  "FB ERROR", "DATA ERROR", "BUFFER FULL", "STOPPED", "ERR", "?",
];

export const PROTOCOLES = {
  0: "Automatique",
  1: "SAE J1850 PWM",
  2: "SAE J1850 VPW",
  3: "ISO 9141-2",
  4: "ISO 14230-4 KWP (init 5 bauds)",
  5: "ISO 14230-4 KWP (init rapide)",
  6: "ISO 15765-4 CAN 11 bits 500 kbit/s",
  7: "ISO 15765-4 CAN 29 bits 500 kbit/s",
  8: "ISO 15765-4 CAN 11 bits 250 kbit/s",
  9: "ISO 15765-4 CAN 29 bits 250 kbit/s",
  A: "SAE J1939 CAN",
};

export class ErreurOBD extends Error {}

export class Elm327 {
  constructor(liaison, journal = () => {}) {
    this.liaison = liaison;
    this.journal = journal;
    this.version = "";
    this.protocole = null; // numéro (chaîne) ex. "6"
    this.estSTN = false;
    this.file = Promise.resolve(); // sérialise les commandes
    this.adressage = null;
  }

  get estCAN() {
    return ["6", "7", "8", "9"].includes(this.protocoleActif || this.protocole);
  }

  get estCAN29() {
    return ["7", "9"].includes(this.protocoleActif || this.protocole);
  }

  /** Envoie une commande brute et renvoie le texte (sans écho ni prompt). File d'attente stricte. */
  commande(cmd, options) {
    const tache = this.file.then(async () => {
      this.journal("→", cmd);
      const brut = await this.liaison.envoyer(cmd, options);
      const texte = brut.replace(/\r/g, "\n").split("\n").map((l) => l.trim())
        .filter((l) => l && l !== cmd && !/^SEARCHING/i.test(l)).join("\n");
      this.journal("←", texte || "(vide)");
      return texte;
    });
    this.file = tache.catch(() => {});
    return tache;
  }

  async initialiser(protocole = "0") {
    const id = await this.commande("ATZ", { delai: 6000 });
    this.version = (id.match(/ELM327[^\n]*/i) || [id.split("\n").pop()])[0];
    await this.commande("ATE0");
    await this.commande("ATL0");
    await this.commande("ATS1");
    await this.commande("ATH1");
    await this.commande("ATAT1");
    try {
      const sti = await this.commande("STI", { delai: 1500 });
      if (/STN|OBDLink/i.test(sti)) { this.estSTN = true; this.version = sti.split("\n")[0]; }
    } catch { /* ELM327 simple */ }
    await this.commande(`ATSP${protocole}`);
    // Premier échange : déclenche la recherche automatique du protocole.
    const r = await this.commande("0100", { delai: 15000 });
    if (contientErreur(r)) {
      throw new ErreurOBD(
        "Le véhicule ne répond pas. Vérifiez que le contact est mis (ou le moteur tourne) et que la prise OBD est bien branchée.",
      );
    }
    const dpn = await this.commande("ATDPN");
    this.protocole = dpn.replace(/^A/i, "").trim().toUpperCase();
    this.protocoleActif = this.protocole;
    return { version: this.version, protocole: this.protocole, nomProtocole: PROTOCOLES[this.protocole] || dpn };
  }

  async tension() {
    const r = await this.commande("ATRV");
    const v = parseFloat(r);
    return Number.isFinite(v) ? v : null;
  }

  /**
   * Choisit le calculateur interrogé.
   * null = adressage OBD fonctionnel par défaut (tous les calculateurs moteur/boîte répondent).
   * { tx: "7E0", rx: "7E8" } en CAN 11 bits, { tx: "18DA10F1", rx: "18DAF110" } en CAN 29 bits.
   */
  async definirAdressage(adr) {
    const cle = adr ? `${adr.tx}/${adr.rx}` : "defaut";
    const cleActuelle = this.adressage ? `${this.adressage.tx}/${this.adressage.rx}` : "defaut";
    if (cle === cleActuelle) return;
    if (!adr) {
      await this.commande("ATD");
      for (const c of ["ATE0", "ATL0", "ATS1", "ATH1", "ATAT1"]) await this.commande(c);
      await this.commande(`ATSP${this.protocole || "0"}`);
      this.protocoleActif = this.protocole;
    } else if (adr.tx.length === 8) {
      // CAN 29 bits : on bascule le protocole si le bus a été détecté en 11 bits (même débit).
      const voulu = this.protocole === "8" || this.protocole === "9" ? "9" : "7";
      if (this.protocoleActif !== voulu) { await this.commande(`ATSP${voulu}`); this.protocoleActif = voulu; }
      await this.commande(`ATCP${adr.tx.slice(0, 2)}`);
      await this.commande(`ATSH${adr.tx.slice(2)}`);
      await this.commande(`ATCRA${adr.rx}`);
    } else {
      const voulu = this.protocole === "7" ? "6" : this.protocole === "9" ? "8" : this.protocole;
      if (this.protocoleActif !== voulu) { await this.commande(`ATSP${voulu}`); this.protocoleActif = voulu; }
      await this.commande(`ATSH${adr.tx}`);
      await this.commande(`ATCRA${adr.rx}`);
    }
    this.adressage = adr || null;
  }

  /** Délai d'attente de réponse du véhicule (ATST, pas de 4 ms). Plus court = balayage plus rapide. */
  async delaiReponse(ms) {
    const v = Math.max(1, Math.min(255, Math.round(ms / 4)));
    await this.commande(`ATST${v.toString(16).toUpperCase().padStart(2, "0")}`);
  }

  /** Session maintenue (Tester Present) gérée par l'appelant si besoin. */

  /**
   * Envoie une requête de diagnostic (octets hexa, ex. "0105" ou "22F190").
   * Renvoie [{ ecu, octets: number[] }] : une entrée par calculateur ayant répondu,
   * charge utile complète (trames ISO-TP réassemblées, en-têtes et contrôle retirés).
   */
  async requete(hex, options = {}) {
    const brut = await this.commande(hex.replace(/\s+/g, ""), { delai: options.delai ?? 5000 });
    if (contientErreur(brut)) {
      if (/NO DATA/i.test(brut)) return [];
      throw new ErreurOBD(brut.split("\n")[0]);
    }
    const lignes = brut.split("\n").filter((l) => /^[0-9A-F ]+$/i.test(l));
    const reponses = this.estCAN ? this._analyserCAN(lignes) : this._analyserAncien(lignes);
    // Les réponses « 7F xx 78 » signifient « patientez » : on ne les garde que s'il n'y a rien d'autre.
    const finales = reponses.filter((r) => !(r.octets[0] === 0x7f && r.octets[2] === 0x78));
    return finales.length ? finales : reponses;
  }

  _analyserCAN(lignes) {
    const tailleEntete = this.estCAN29 ? 4 : 1;
    const parEcu = new Map();
    for (const ligne of lignes) {
      const jetons = ligne.split(" ").filter(Boolean);
      let ecu;
      let octets;
      if (!this.estCAN29 && jetons[0].length === 3) {
        ecu = jetons[0].toUpperCase();
        octets = jetons.slice(1).map((h) => parseInt(h, 16));
      } else {
        ecu = jetons.slice(0, tailleEntete).join("").toUpperCase();
        octets = jetons.slice(tailleEntete).map((h) => parseInt(h, 16));
      }
      if (!parEcu.has(ecu)) parEcu.set(ecu, []);
      parEcu.get(ecu).push(octets);
    }
    const resultat = [];
    for (const [ecu, trames] of parEcu) {
      let charge = [];
      let attendu = 0;
      for (const t of trames) {
        const type = t[0] >> 4;
        if (type === 0) {
          // trame unique : longueur sur les 4 bits bas
          const n = t[0] & 0x0f;
          resultat.push({ ecu, octets: t.slice(1, 1 + n) });
        } else if (type === 1) {
          attendu = ((t[0] & 0x0f) << 8) | t[1];
          charge = t.slice(2);
        } else if (type === 2) {
          charge.push(...t.slice(1));
        }
      }
      if (attendu) resultat.push({ ecu, octets: charge.slice(0, attendu) });
    }
    return resultat;
  }

  _analyserAncien(lignes) {
    // K-Line / J1850 : 3 octets d'en-tête, dernier octet = somme de contrôle.
    const parEcu = new Map();
    for (const ligne of lignes) {
      const o = ligne.split(" ").filter(Boolean).map((h) => parseInt(h, 16));
      if (o.length < 5) continue;
      const ecu = o[2].toString(16).toUpperCase().padStart(2, "0");
      if (!parEcu.has(ecu)) parEcu.set(ecu, []);
      parEcu.get(ecu).push(o.slice(3, -1));
    }
    const resultat = [];
    for (const [ecu, msgs] of parEcu) for (const octets of msgs) resultat.push({ ecu, octets });
    return resultat;
  }
}

export function contientErreur(texte) {
  const t = texte.toUpperCase();
  return ERREURS.some((e) => (e === "?" ? t.trim() === "?" : t.includes(e)));
}
