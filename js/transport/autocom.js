// Pilote de la valise Autocom CDP, écrit à partir des échanges observés avec le logiciel d'origine.
// Langage texte, 38400 bauds 8N1, chaque commande se termine par un retour chariot (CR) :
//   *201 → version du micrologiciel (ex. *1310)     *20A → modèle (*CDP)     readserial → numéro de série
//   *203 → canal ouvert ? (*0 / *1)                  *607 → fermer le canal
//   OBD générique : *650 puis *652 (détection auto → « *ISO 15765-4 (CAN 11-500) »),
//                   *608 LL BB BB… (hexa, LL = longueur) → *E8 41 0C … (ID réponse, octets hexa) ; *FF = pas de réponse
//   Diagnostic constructeur (CAN 11 bits) :
//     *668_0_<kbit/s>_<ID émission>_<ID réception>_000_<ID>_<trame 8 octets>_100_<demande de session>#
//        → réponse à la demande de session, en décimal (ex. *80 3 0 40 0 200 = 50 03 00 28 00 C8)
//     *608p00 (octet de bourrage), *606B001_<ID>_<trame 8 octets> (message périodique de maintien)
//     *608_22_F1_90 (octets hexa séparés par _) → *98 241 144 … (réponse en décimal)
// Même interface que le pilote ELM327 : initialiser, requete, definirAdressage, estCAN…

import { PROTOCOLES } from "./elm327.js";

export class ErreurAutocom extends Error {}

const CR = 0x0d;

export class Autocom {
  /**
   * @param {{ouvrir:Function, echanger:Function, fermer:Function}} liaison pont PC ou WebUSB
   */
  constructor(liaison, journal = () => {}) {
    this.liaison = liaison;
    this.journal = journal;
    this.version = "";
    this.protocole = null;
    this.protocoleActif = null;
    this.adressage = null;
    this.file = Promise.resolve();
    this.nom = "Valise Autocom CDP";
    this.sans29 = true; // CAN 29 bits pas encore relevé sur cette valise
  }

  get estCAN() { return ["6", "7", "8", "9"].includes(this.protocoleActif || this.protocole); }
  get estCAN29() { return ["7", "9"].includes(this.protocoleActif || this.protocole); }

  /** Envoie une commande texte et renvoie la réponse (sans CR). File d'attente stricte. */
  commande(texte, delai = 3000) {
    const tache = this.file.then(async () => {
      this.journal("→", texte);
      const hex = [...texte].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("") + "0d";
      const r = await this.liaison.echanger(hex, delai, CR);
      const reponse = (r.texte || "").replace(/\.+$/, "").replace(/\.\./g, "").trim();
      // le texte renvoyé remplace les octets non imprimables par des points : on reconstruit depuis l'hexa
      const brut = (r.recu || "").split(" ").filter(Boolean).map((h) => String.fromCharCode(parseInt(h, 16))).join("");
      const propre = brut.replace(/[\r\n]+/g, "\n").trim() || reponse;
      this.journal("←", propre || "(rien)");
      return propre;
    });
    this.file = tache.catch(() => {});
    return tache;
  }

  async initialiser() {
    await this.liaison.ouvrir(38400);
    const v = await this.commande("*201", 2000);
    if (!v.startsWith("*")) {
      throw new ErreurAutocom("La valise ne répond pas. Vérifiez qu'elle est branchée sur la prise OBD, contact mis.");
    }
    const modele = await this.commande("*20A", 2000);
    const serie = await this.commande("readserial", 2000).catch(() => "");
    this.version = `${modele.replace("*", "")} micrologiciel ${v.replace("*", "")}${serie ? ` · n° ${serie}` : ""}`;
    await this._modeOBD();
    return { version: this.version, protocole: this.protocole, nomProtocole: this.nomProtocole };
  }

  async _modeOBD() {
    await this.commande("*607", 2000).catch(() => {});
    await this.commande("*650", 2000);
    const p = (await this.commande("*652", 20000)).replace(/^\*/, "");
    if (!p || p === "FF" || p === "0") {
      throw new ErreurAutocom("Le véhicule ne répond pas en OBD. Contact mis ? Prise bien enfoncée ?");
    }
    this.nomProtocole = p;
    this.protocole =
      /15765.*29.*500/.test(p) ? "7" : /15765.*29.*250/.test(p) ? "9" :
      /15765.*250/.test(p) ? "8" : /15765/.test(p) ? "6" :
      /14230.*rapide|fast/i.test(p) ? "5" : /14230/.test(p) ? "4" :
      /9141/.test(p) ? "3" : /VPW/.test(p) ? "2" : /PWM/.test(p) ? "1" : "6";
    this.protocoleActif = this.protocole;
    this.adressage = null;
    if (!this.nomProtocole) this.nomProtocole = PROTOCOLES[this.protocole];
  }

  async tension() {
    return null; // commande de mesure de tension non identifiée dans les échanges observés
  }

  async delaiReponse() { /* géré par la valise */ }

  /**
   * Ouvre un canal de diagnostic constructeur vers un calculateur (CAN 11 bits).
   * null = retour au mode OBD générique.
   */
  async definirAdressage(adr) {
    const cle = adr ? `${adr.tx}/${adr.rx}` : "defaut";
    const cleActuelle = this.adressage ? `${this.adressage.tx}/${this.adressage.rx}` : "defaut";
    if (cle === cleActuelle) return;
    if (!adr) { await this._modeOBD(); return; }
    if (adr.tx.length !== 3) throw new ErreurAutocom("Adressage CAN 29 bits pas encore pris en charge avec la valise Autocom.");
    await this.commande("*607", 2000).catch(() => {});
    const vitesse = adr.vitesse || 500;
    const session = (adr.session || [0x10, 0x03]).map(h2).join("_");
    const r = await this.commande(`*668_0_${vitesse}_${adr.tx}_${adr.rx}_000_${adr.tx}_03_22_F1_00_00_00_00_00_100_${session}#`, 4000);
    this.adressage = adr;
    this.protocoleActif = "6";
    this.reponseSession = decimal(r);
    await this.commande("*608p00", 2000);
    await this.commande(`*606B001_${adr.tx}_03_22_F1_00_00_00_00_00`, 2000).catch(() => {});
  }

  /** Requête de diagnostic : même format de retour que le pilote ELM327. */
  async requete(hex, options = {}) {
    const octets = (hex.replace(/\s+/g, "").match(/../g) || []).map((x) => parseInt(x, 16));
    if (!this.adressage) {
      const r = await this.commande(`*608 ${h2(octets.length)} ${octets.map(h2).join(" ")}`, options.delai ?? 5000);
      return r.split("\n").map((l) => l.replace(/^\*/, "").trim()).filter((l) => l && l !== "FF")
        .map((l) => {
          const j = l.split(/\s+/);
          return { ecu: `7${j[0]}`, octets: j.slice(1).map((x) => parseInt(x, 16)) };
        })
        .filter((x) => x.octets.length && x.octets.every((n) => Number.isFinite(n)));
    }
    const r = await this.commande(`*608_${octets.map(h2).join("_")}`, options.delai ?? 5000);
    const d = decimal(r);
    return d.length ? [{ ecu: this.adressage.rx, octets: d }] : [];
  }
}

function h2(n) { return n.toString(16).toUpperCase().padStart(2, "0"); }

/** « *98 241 144 51 » → [98, 241, 144, 51] ; « *FF » ou vide → [] */
function decimal(r) {
  const t = String(r).split("\n")[0].replace(/^\*/, "").trim();
  if (!t || t === "FF" || !/^\d+( \d+)*$/.test(t)) return [];
  return t.split(" ").map(Number);
}
