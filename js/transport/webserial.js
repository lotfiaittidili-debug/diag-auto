// Liaison série via l'API Web Serial (Edge / Chrome).
// Sert pour les adaptateurs ELM327 / OBDLink (STN) en USB ou Bluetooth (port COM).
// Un échange = une commande texte terminée par \r, réponse terminée par le prompt '>'.

export class LiaisonWebSerial {
  constructor({ baud = 38400 } = {}) {
    this.baud = baud;
    this.port = null;
    this.lecteur = null;
    this.tampon = "";
    this.attente = null; // { resoudre, rejeter, minuteur }
    this.nom = "Adaptateur série";
  }

  static disponible() {
    return typeof navigator !== "undefined" && "serial" in navigator;
  }

  async ouvrir() {
    if (!LiaisonWebSerial.disponible()) {
      throw new Error("Ce navigateur ne gère pas Web Serial. Utilisez Microsoft Edge ou Google Chrome.");
    }
    this.port = await navigator.serial.requestPort();
    await this.port.open({ baudRate: this.baud, bufferSize: 4096 });
    const info = this.port.getInfo?.() || {};
    if (info.usbVendorId) {
      this.nom = `USB ${hex4(info.usbVendorId)}:${hex4(info.usbProductId)}`;
    }
    this._boucleLecture();
  }

  async _boucleLecture() {
    const decodeur = new TextDecoder();
    while (this.port?.readable) {
      this.lecteur = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.lecteur.read();
          if (done) break;
          this.tampon += decodeur.decode(value, { stream: true });
          const i = this.tampon.indexOf(">");
          if (i >= 0 && this.attente) {
            const reponse = this.tampon.slice(0, i);
            this.tampon = this.tampon.slice(i + 1);
            const { resoudre, minuteur } = this.attente;
            this.attente = null;
            clearTimeout(minuteur);
            resoudre(reponse);
          }
        }
      } catch {
        // port débranché ou fermé : on sort
        break;
      } finally {
        this.lecteur?.releaseLock();
      }
    }
  }

  async envoyer(commande, { delai = 4000 } = {}) {
    if (!this.port?.writable) throw new Error("Port non ouvert");
    if (this.attente) throw new Error("Commande déjà en cours");
    this.tampon = "";
    const promesse = new Promise((resoudre, rejeter) => {
      const minuteur = setTimeout(() => {
        this.attente = null;
        rejeter(new Error(`Pas de réponse à « ${commande} »`));
      }, delai);
      this.attente = { resoudre, rejeter, minuteur };
    });
    const ecrivain = this.port.writable.getWriter();
    try {
      await ecrivain.write(new TextEncoder().encode(commande + "\r"));
    } finally {
      ecrivain.releaseLock();
    }
    return promesse;
  }

  async fermer() {
    try { await this.lecteur?.cancel(); } catch { /* déjà fermé */ }
    try { await this.port?.close(); } catch { /* déjà fermé */ }
    this.port = null;
  }
}

function hex4(n) {
  return n.toString(16).toUpperCase().padStart(4, "0");
}
