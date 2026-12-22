// Accès direct à la valise Autocom CDP (puce FTDI) depuis le navigateur, via WebUSB.
// Fonctionne dans Chrome / Edge :
//  - sur Android, valise branchée au téléphone par un câble USB OTG (aucun PC) ;
//  - sur Windows, si le pilote « WinUsb Device » est associé à la valise.
// Même interface que le pont PC (autocom-pont.js) : ouvrir(baud), echanger(hex, delai), fermer(), etat().

const FILTRES = [{ vendorId: 0x0403, productId: 0xd6de }, { vendorId: 0x0403, productId: 0xd6da }];
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

function diviseurBM(baud) {
  const codes = [0, 3, 2, 4, 1, 5, 6, 7];
  const d8 = Math.round((3000000 * 8) / baud);
  let entier = d8 >> 3;
  const frac = d8 & 7;
  if (entier === 1 && frac === 0) entier = 0;
  const v = entier | (codes[frac] << 14);
  return { valeur: v & 0xffff, index: (v >> 16) & 1 };
}

const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join(" ");
const ascii = (b) => [...b].map((x) => (x >= 0x20 && x < 0x7f ? String.fromCharCode(x) : ".")).join("");

export class ValiseWebUSB {
  constructor() {
    this.dev = null;
    this.recus = [];
    this.lecture = false;
    this.epIn = 1;
    this.epOut = 2;
  }

  static disponible() {
    return typeof navigator !== "undefined" && "usb" in navigator;
  }

  /** Doit être appelé depuis un clic (le navigateur demande à l'utilisateur de choisir la valise). */
  async autoriser() {
    const deja = (await navigator.usb.getDevices()).find((d) => FILTRES.some((f) => f.vendorId === d.vendorId && f.productId === d.productId));
    this.dev = deja || (await navigator.usb.requestDevice({ filters: FILTRES }));
    return this.dev;
  }

  async _ouvrirUSB() {
    if (!this.dev) await this.autoriser();
    if (!this.dev.opened) {
      await this.dev.open();
      if (this.dev.configuration === null) await this.dev.selectConfiguration(1);
      await this.dev.claimInterface(0);
      const alt = this.dev.configuration.interfaces[0].alternate;
      this.epIn = alt.endpoints.find((e) => e.direction === "in")?.endpointNumber ?? 1;
      this.epOut = alt.endpoints.find((e) => e.direction === "out")?.endpointNumber ?? 2;
      this._boucleLecture();
    }
  }

  _ctrl(request, value, index = 1) {
    return this.dev.controlTransferOut({ requestType: "vendor", recipient: "device", request, value, index });
  }

  async _ctrlIn(request, value, index, longueur) {
    const r = await this.dev.controlTransferIn({ requestType: "vendor", recipient: "device", request, value, index }, longueur);
    return new Uint8Array(r.data.buffer);
  }

  async _boucleLecture() {
    this.lecture = true;
    while (this.lecture && this.dev?.opened) {
      try {
        const r = await this.dev.transferIn(this.epIn, 512);
        const d = new Uint8Array(r.data.buffer);
        for (let k = 0; k < d.length; k += 64) this.recus.push(...d.subarray(k + 2, Math.min(k + 64, d.length)));
        if (d.length <= 2) await attendre(3);
      } catch {
        break;
      }
    }
  }

  async ouvrir(baud = 38400, parite = 0, stop = 0) {
    await this._ouvrirUSB();
    await this._ctrl(0x00, 0x0000);
    await this._ctrl(0x00, 0x0001);
    await this._ctrl(0x00, 0x0002);
    const { valeur, index } = diviseurBM(baud);
    await this._ctrl(0x03, valeur, (index << 8) | 1);
    await this._ctrl(0x04, 8 | (parite << 8) | (stop << 11));
    await this._ctrl(0x02, 0x0000);
    await this._ctrl(0x09, 2);
    // comme le logiciel d'origine : DTR inactif, RTS actif
    await this._ctrl(0x01, 0x0100);
    await this._ctrl(0x01, 0x0202);
    this.recus = [];
    return { ok: true, baud };
  }

  async etat() {
    try {
      await this._ouvrirUSB();
    } catch {
      return { presente: false };
    }
    const mots = [];
    for (let a = 0; a < 64; a++) mots.push(...(await this._ctrlIn(0x90, 0, a, 2)));
    const lire = (ptr) => {
      const off = ptr & 0x7f;
      let s = "";
      for (let k = off + 2; k < off + mots[off]; k += 2) s += String.fromCharCode(mots[k]);
      return s;
    };
    const m = await this._ctrlIn(0x05, 0, 1, 2);
    return {
      presente: true,
      bcdDevice: `${this.dev.deviceVersionMajor}${this.dev.deviceVersionMinor}${this.dev.deviceVersionSubminor}`,
      identite: { fabricant: lire(mots[0x0e]), produit: lire(mots[0x10]), serie: lire(mots[0x12]) },
      alimentee: !(m[1] & 0x10),
    };
  }

  async echanger(hexTexte, delai = 800, fin = null, silence = 60) {
    const octets = new Uint8Array((String(hexTexte).replace(/[^0-9a-f]/gi, "").match(/../g) || []).map((h) => parseInt(h, 16)));
    this.recus = [];
    if (octets.length) await this.dev.transferOut(this.epOut, octets);
    const debut = Date.now();
    let n = 0;
    let calme = Date.now();
    while (Date.now() - debut < delai) {
      await attendre(5);
      if (this.recus.length !== n) {
        n = this.recus.length; calme = Date.now();
        if (fin !== null && this.recus[n - 1] === fin) break;
      } else if (fin === null && octets.length && n > 0 && Date.now() - calme >= silence) break;
    }
    const r = this.recus.splice(0);
    return { envoye: hex(octets), recu: hex(r), texte: ascii(r), n: r.length };
  }

  async fermer() {
    this.lecture = false;
    try { await this.dev?.releaseInterface(0); } catch { /* déjà libérée */ }
    try { await this.dev?.close(); } catch { /* déjà fermée */ }
    return { ok: true };
  }
}
