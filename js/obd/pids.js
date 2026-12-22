// Paramètres OBD-II mode 01 (SAE J1979) les plus utiles en atelier.
// f(octets) reçoit les octets de données après le numéro de PID.

const s16 = (a, b) => { const v = (a << 8) | b; return v & 0x8000 ? v - 0x10000 : v; };

export const PIDS = {
  0x01: { nom: "État des moniteurs / voyant", unite: "", f: (o) => ({ mil: !!(o[0] & 0x80), nbDefauts: o[0] & 0x7f, diesel: !!(o[1] & 0x08) }), special: true },
  0x04: { nom: "Charge moteur calculée", unite: "%", f: (o) => (o[0] * 100) / 255, min: 0, max: 100 },
  0x05: { nom: "Température liquide refroidissement", unite: "°C", f: (o) => o[0] - 40, min: -40, max: 130 },
  0x0b: { nom: "Pression admission (MAP)", unite: "kPa", f: (o) => o[0], min: 0, max: 255 },
  0x0c: { nom: "Régime moteur", unite: "tr/min", f: (o) => ((o[0] << 8) | o[1]) / 4, min: 0, max: 6000 },
  0x0d: { nom: "Vitesse véhicule", unite: "km/h", f: (o) => o[0], min: 0, max: 220 },
  0x0f: { nom: "Température air admission", unite: "°C", f: (o) => o[0] - 40, min: -40, max: 100 },
  0x10: { nom: "Débit d'air (MAF)", unite: "g/s", f: (o) => ((o[0] << 8) | o[1]) / 100, min: 0, max: 300 },
  0x11: { nom: "Position papillon", unite: "%", f: (o) => (o[0] * 100) / 255, min: 0, max: 100 },
  0x1f: { nom: "Temps depuis démarrage", unite: "s", f: (o) => (o[0] << 8) | o[1] },
  0x21: { nom: "Distance avec voyant allumé", unite: "km", f: (o) => (o[0] << 8) | o[1] },
  0x23: { nom: "Pression rampe gazole", unite: "bar", f: (o) => (((o[0] << 8) | o[1]) * 10) / 100, min: 0, max: 2000 },
  0x2c: { nom: "Commande EGR", unite: "%", f: (o) => (o[0] * 100) / 255, min: 0, max: 100 },
  0x2f: { nom: "Niveau carburant", unite: "%", f: (o) => (o[0] * 100) / 255, min: 0, max: 100 },
  0x31: { nom: "Distance depuis effacement défauts", unite: "km", f: (o) => (o[0] << 8) | o[1] },
  0x33: { nom: "Pression atmosphérique", unite: "kPa", f: (o) => o[0] },
  0x42: { nom: "Tension calculateur", unite: "V", f: (o) => ((o[0] << 8) | o[1]) / 1000, min: 10, max: 15 },
  0x46: { nom: "Température ambiante", unite: "°C", f: (o) => o[0] - 40 },
  0x49: { nom: "Position pédale accélérateur", unite: "%", f: (o) => (o[0] * 100) / 255, min: 0, max: 100 },
  0x5c: { nom: "Température huile moteur", unite: "°C", f: (o) => o[0] - 40, min: -40, max: 150 },
  0x5e: { nom: "Consommation instantanée", unite: "L/h", f: (o) => ((o[0] << 8) | o[1]) / 20 },
  // --- Filtre à particules (FAP / DPF), normalisés depuis ~2010, pas présents sur tous les véhicules ---
  0x7a: {
    nom: "FAP rangée 1 : pression différentielle", unite: "kPa", fap: true, min: 0, max: 40,
    f: (o) => (o[0] & 0x01 ? s16(o[1], o[2]) / 100 : null),
  },
  0x7b: {
    nom: "FAP rangée 2 : pression différentielle", unite: "kPa", fap: true, min: 0, max: 40,
    f: (o) => (o[0] & 0x01 ? s16(o[1], o[2]) / 100 : null),
  },
  0x7c: {
    nom: "FAP : température entrée", unite: "°C", fap: true, min: 0, max: 700,
    f: (o) => (o[0] & 0x01 ? ((o[1] << 8) | o[2]) / 10 - 40 : null),
  },
};

/** Ordre d'affichage par défaut des données en direct. */
export const PIDS_TABLEAU = [0x0c, 0x0d, 0x05, 0x5c, 0x04, 0x0b, 0x10, 0x23, 0x2c, 0x0f, 0x46, 0x2f, 0x42, 0x49];
export const PIDS_FAP = [0x7a, 0x7b, 0x7c];
