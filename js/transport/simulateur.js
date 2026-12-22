// Simulateur d'adaptateur ELM327 branché sur une Fiat diesel fictive (CAN 11 bits, calculateur 7E8).
// Il répond en texte exactement comme un vrai ELM327 (en-têtes activés, trames ISO-TP),
// ce qui permet de tester toute la chaîne logicielle sans voiture.
// Aucune de ces valeurs ne provient d'un vrai véhicule.

const VIN = "ZFA19900000123456"; // fictif
const NOM_ECU = "ECM-EngineControl";

export class LiaisonSimulee {
  constructor() {
    this.nom = "Simulateur (aucune voiture)";
    this.defauts = ["P2463", "P2002", "P0401"];
    this.enAttente = ["P244B"];
    this.debut = Date.now();
    this.entete = "7DF";
    this.priorite = "18";
    this.protocole = "6";
    this.suie = 82; // % de charge en suie
    this.regeneration = false;
  }

  async ouvrir() {}
  async fermer() {}

  async envoyer(cmd) {
    await new Promise((r) => setTimeout(r, 25 + Math.random() * 40));
    return this._repondre(cmd.trim().toUpperCase()) + "\r\r";
  }

  _repondre(c) {
    if (c === "ATZ") return "\r\rELM327 v1.5 (simulateur)";
    if (c === "ATI") return "ELM327 v1.5 (simulateur)";
    if (c === "STI") return "?";
    if (c === "ATDPN") return "A6";
    if (c === "ATRV") return `${(13.9 + Math.random() * 0.2).toFixed(1)}V`;
    if (c.startsWith("ATSH")) { this.entete = c.slice(4); return "OK"; }
    if (c.startsWith("ATCP")) { this.priorite = c.slice(4); return "OK"; }
    if (c.startsWith("ATSP")) { this.protocole = c.slice(4) === "0" ? "6" : c.slice(4); return "OK"; }
    if (c === "ATD") { this.entete = "7DF"; this.protocole = "6"; return "OK"; }
    if (c.startsWith("AT")) return "OK";

    // Diagnostic constructeur (UDS), calculateurs fictifs
    const cible = this.protocole === "7" ? CALCULATEURS_29[this.priorite + this.entete] : CALCULATEURS_11[this.entete];
    if (cible) return this._uds(cible, c);
    if (this.protocole === "7" || this.entete !== "7DF") return "NO DATA";

    const service = c.slice(0, 2);
    if (service === "01") return this._mode01(c.slice(2));
    if (service === "02") return this._mode02(c.slice(2));
    if (service === "03") return this._defauts(0x43, this.defauts);
    if (service === "07") return this._defauts(0x47, this.enAttente);
    if (service === "0A") return this._defauts(0x4a, []);
    if (service === "04") { this.defauts = []; this.enAttente = []; return trame([0x44]); }
    if (c === "0902") return trame([0x49, 0x02, 0x01, ...ascii(VIN)]);
    if (c === "090A") return trame([0x49, 0x0a, 0x01, ...ascii(NOM_ECU.padEnd(20, "\0"))]);
    if (c === "0904") return trame([0x49, 0x04, 0x01, ...ascii("55260384    ")]);
    return "NO DATA";
  }

  _uds(ecu, c) {
    const o = c.match(/../g).map((h) => parseInt(h, 16));
    const rep = (charge) => trame(charge, ecu.rx29 && this.protocole === "7" ? ecu.rx29 : ecu.rx11);
    const neg = (code) => rep([0x7f, o[0], code]);
    if (o[0] === 0x3e) return rep([0x7e, 0x00]);
    if (o[0] === 0x10) return rep([0x50, o[1], 0x00, 0x32, 0x01, 0xf4]);
    if (o[0] === 0x22) {
      const did = (o[1] << 8) | o[2];
      if (did === 0x18e7) return rep([0x62, 0x18, 0xe7, this.regenFin && Date.now() < this.regenFin ? 1 : 0]);
      const v = ecu.dids[did];
      return v ? rep([0x62, o[1], o[2], ...ascii(v)]) : neg(0x31);
    }
    if (o[0] === 0x19 && o[1] === 0x02) {
      const liste = ecu === CALCULATEURS_11["7E0"] ? this.defauts : ecu.defauts;
      return rep([0x59, 0x02, 0xff, ...liste.flatMap((d) => [...dtcOctets(d), 0x00, 0x09])]);
    }
    if (o[0] === 0x31 && ((o[2] << 8) | o[3]) === 0x0314) {
      // régénération Fiat simulée : 30 s
      if (o[1] === 0x01) { this.regenFin = Date.now() + 30000; this.regeneration = true; setTimeout(() => (this.regeneration = false), 30000); return rep([0x71, 0x01, 0x03, 0x14]); }
      if (o[1] === 0x02) { this.regenFin = 0; return rep([0x71, 0x02, 0x03, 0x14]); }
    }
    if (o[0] === 0x01) { const d = this._pid(o[1]); return d ? rep([0x41, o[1], ...d]) : neg(0x12); }
    if (o[0] === 0x31) return neg(0x33); // autres routines refusées par le simulateur
    return neg(0x11);
  }

  _valeurs() {
    const t = (Date.now() - this.debut) / 1000;
    const rpm = 820 + 40 * Math.sin(t / 2) + Math.random() * 20;
    const eau = Math.min(88, 45 + t * 0.8);
    const dp = (this.suie / 100) * 7 + Math.random() * 0.3; // kPa au ralenti
    const tFap = this.regeneration ? Math.min(620, 250 + t * 4) : 180 + Math.random() * 15;
    return { rpm, eau, dp, tFap, t };
  }

  _pid(pid) {
    const v = this._valeurs();
    switch (pid) {
      case 0x00: case 0x20: case 0x40: case 0x60: return masque(pid);
      case 0x01: return [(this.defauts.length ? 0x80 : 0) | this.defauts.length, 0x0f, 0x65, 0x40];
      case 0x04: return [Math.round(22 * 2.55)];
      case 0x05: return [Math.round(v.eau + 40)];
      case 0x0b: return [101];
      case 0x0c: return u16(v.rpm * 4);
      case 0x0d: return [0];
      case 0x0f: return [Math.round(24 + 40)];
      case 0x10: return u16(Math.round(9.5 * 100));
      case 0x11: return [0];
      case 0x1f: return u16(Math.round(v.t));
      case 0x21: return u16(412);
      case 0x23: return u16(Math.round((290 + Math.random() * 10) * 10));
      case 0x2c: return [Math.round(35 * 2.55)];
      case 0x2f: return [Math.round(48 * 2.55)];
      case 0x31: return u16(1320);
      case 0x33: return [100];
      case 0x42: return u16(Math.round(13.95 * 1000));
      case 0x46: return [Math.round(12 + 40)];
      case 0x49: return [0];
      case 0x5c: return [Math.round(v.eau - 4 + 40)];
      case 0x7a: return [0x01, ...u16(Math.round(v.dp * 100)), 0, 0, 0, 0];
      case 0x7c: return [0x01, ...u16(Math.round((v.tFap + 40) * 10)), 0, 0, 0, 0, 0, 0];
      default: return null;
    }
  }

  _mode01(reste) {
    const pids = reste.match(/../g)?.map((h) => parseInt(h, 16)) || [];
    const charge = [0x41];
    for (const p of pids) {
      const d = this._pid(p);
      if (d) charge.push(p, ...d);
    }
    return charge.length > 1 ? trame(charge) : "NO DATA";
  }

  _mode02(reste) {
    const pid = parseInt(reste.slice(0, 2), 16);
    if (!this.defauts.length) return "NO DATA";
    if (pid === 0x02) return trame([0x42, 0x02, 0x00, ...dtcOctets(this.defauts[0])]);
    const d = this._pid(pid);
    return d ? trame([0x42, pid, 0x00, ...d]) : "NO DATA";
  }

  _defauts(reponse, liste) {
    return trame([reponse, liste.length, ...liste.flatMap(dtcOctets)]);
  }
}

const MOTEUR = {
  rx11: "7E8", rx29: "18 DA F1 10",
  dids: { 0xf190: VIN, 0xf187: "55260384", 0xf18c: "SIM0001234", 0xf195: "MJD8F3.S2", 0xf197: "MJD 8F3" },
  defauts: [],
};
const CALCULATEURS_11 = { "7E0": MOTEUR };
const CALCULATEURS_29 = {
  "18DA10F1": MOTEUR,
  "18DA28F1": { rx29: "18 DA F1 28", dids: { 0xf187: "51893645", 0xf197: "ABS 8.0" }, defauts: ["C1020"] },
  "18DA40F1": { rx29: "18 DA F1 40", dids: { 0xf187: "51904561", 0xf197: "BSI" }, defauts: ["U0155"] },
  "18DA60F1": { rx29: "18 DA F1 60", dids: { 0xf187: "51916329", 0xf197: "Tableau de bord" }, defauts: [] },
};

/** Met une charge utile en trames CAN ISO-TP telles qu'un ELM327 les affiche (en-têtes activés). */
function trame(charge, ecu = "7E8") {
  const h = (n) => n.toString(16).toUpperCase().padStart(2, "0");
  if (charge.length <= 7) {
    return `${ecu} ${[charge.length, ...charge, ...Array(7 - charge.length).fill(0xaa)].map(h).join(" ")}`;
  }
  const lignes = [`${ecu} ${[0x10 | (charge.length >> 8), charge.length & 0xff, ...charge.slice(0, 6)].map(h).join(" ")}`];
  let seq = 1;
  for (let k = 6; k < charge.length; k += 7, seq++) {
    const morceau = charge.slice(k, k + 7);
    lignes.push(`${ecu} ${[0x20 | (seq & 0x0f), ...morceau, ...Array(7 - morceau.length).fill(0xaa)].map(h).join(" ")}`);
  }
  return lignes.join("\r");
}

const SUPPORTES = [0x01, 0x04, 0x05, 0x0b, 0x0c, 0x0d, 0x0f, 0x10, 0x11, 0x1f, 0x20, 0x21, 0x23, 0x2c, 0x2f, 0x31,
  0x33, 0x40, 0x42, 0x46, 0x49, 0x5c, 0x60, 0x7a, 0x7c];

/** Masque de support des PID (base+1 .. base+32) au format OBD. */
function masque(base) {
  const o = [0, 0, 0, 0];
  for (const p of SUPPORTES) {
    const k = p - base - 1;
    if (k >= 0 && k < 32) o[k >> 3] |= 0x80 >> (k & 7);
  }
  return o;
}

function u16(n) {
  n = Math.max(0, Math.min(0xffff, Math.round(n)));
  return [n >> 8, n & 0xff];
}

function ascii(s) {
  return [...s].map((c) => c.charCodeAt(0));
}

function dtcOctets(code) {
  const lettre = "PCBU".indexOf(code[0]);
  const n = parseInt(code.slice(1), 16);
  return [(lettre << 6) | (n >> 8), n & 0xff];
}
