// Libellés français des codes défaut génériques (SAE J2012) les plus fréquents,
// avec un accent sur le diesel / FAP. Les codes absents affichent une description par famille.

export const DEFAUTS = {
  P0016: "Corrélation position vilebrequin / arbre à cames",
  P0045: "Turbo : circuit commande de pression de suralimentation",
  P0087: "Pression rampe carburant trop basse",
  P0088: "Pression rampe carburant trop élevée",
  P0093: "Fuite carburant détectée (importante)",
  P0100: "Débitmètre d'air : circuit",
  P0101: "Débitmètre d'air : plage / performance",
  P0102: "Débitmètre d'air : signal bas",
  P0103: "Débitmètre d'air : signal haut",
  P0105: "Capteur pression admission (MAP) : circuit",
  P0110: "Capteur température air admission : circuit",
  P0115: "Capteur température liquide de refroidissement : circuit",
  P0116: "Capteur température liquide de refroidissement : plage / performance",
  P0117: "Capteur température liquide de refroidissement : signal bas",
  P0118: "Capteur température liquide de refroidissement : signal haut",
  P0128: "Thermostat : température de fonctionnement non atteinte",
  P0180: "Capteur température carburant : circuit",
  P0190: "Capteur pression rampe carburant : circuit",
  P0191: "Capteur pression rampe carburant : plage / performance",
  P0201: "Injecteur cylindre 1 : circuit",
  P0202: "Injecteur cylindre 2 : circuit",
  P0203: "Injecteur cylindre 3 : circuit",
  P0204: "Injecteur cylindre 4 : circuit",
  P0234: "Turbo : surpression",
  P0235: "Capteur de suralimentation : circuit",
  P0299: "Turbo : sous-pression (suralimentation insuffisante)",
  P0300: "Ratés d'allumage / combustion aléatoires",
  P0301: "Ratés cylindre 1",
  P0302: "Ratés cylindre 2",
  P0303: "Ratés cylindre 3",
  P0304: "Ratés cylindre 4",
  P0335: "Capteur position vilebrequin : circuit",
  P0340: "Capteur position arbre à cames : circuit",
  P0380: "Bougies de préchauffage : circuit",
  P0381: "Témoin de préchauffage : circuit",
  P0400: "EGR : débit",
  P0401: "EGR : débit insuffisant",
  P0402: "EGR : débit excessif",
  P0403: "EGR : circuit de commande",
  P0404: "EGR : plage / performance",
  P0405: "Capteur position EGR : signal bas",
  P0406: "Capteur position EGR : signal haut",
  P0420: "Catalyseur : efficacité insuffisante",
  P0470: "Capteur pression échappement : circuit",
  P0471: "Capteur pression échappement : plage / performance",
  P0500: "Capteur vitesse véhicule",
  P0560: "Tension système",
  P0562: "Tension système basse",
  P0563: "Tension système haute",
  P0606: "Calculateur moteur : défaut processeur",
  P0670: "Boîtier de préchauffage : circuit",
  P0700: "Boîte de vitesses : défaut présent (voir calculateur de boîte)",
  P1000: "Cycle de diagnostic OBD non terminé (constructeur)",
  P0520: "Capteur / contacteur de pression d'huile moteur : circuit",
  P0521: "Capteur / contacteur de pression d'huile moteur : plage / performance",
  P0522: "Capteur / contacteur de pression d'huile moteur : signal bas",
  P0523: "Capteur / contacteur de pression d'huile moteur : signal haut",
  P0524: "Pression d'huile moteur trop basse",
  P1206: "FAP : régénération nécessaire (code constructeur Fiat)",
  P2002: "FAP : efficacité inférieure au seuil",
  P2031: "Capteur température échappement (rangée 1, capteur 2) : circuit",
  P2032: "Capteur température échappement (rangée 1, capteur 2) : signal bas",
  P2033: "Capteur température échappement (rangée 1, capteur 2) : signal haut",
  P2080: "Capteur température échappement (rangée 1, capteur 1) : plage / performance",
  P2263: "Turbo : performance du système de suralimentation",
  P242F: "FAP : accumulation de cendres excessive",
  P2452: "Capteur pression différentielle FAP : circuit",
  P2453: "Capteur pression différentielle FAP : plage / performance",
  P2454: "Capteur pression différentielle FAP : signal bas",
  P2455: "Capteur pression différentielle FAP : signal haut",
  P2458: "FAP : durée de régénération",
  P2459: "FAP : fréquence de régénération trop élevée",
  P2463: "FAP : accumulation de suie excessive (colmatage)",
  P244A: "FAP : pression différentielle trop basse",
  P244B: "FAP : pression différentielle trop élevée",
  P2BAD: "NOx excessifs, cause inconnue",
  U0001: "Bus CAN haute vitesse",
  U0073: "Bus de communication : arrêt du module de contrôle",
  U0100: "Perte de communication avec le calculateur moteur",
  U0101: "Perte de communication avec le calculateur de boîte",
  U0121: "Perte de communication avec l'ABS",
  U0140: "Perte de communication avec le boîtier de servitude (BSI / BCM)",
  U0155: "Perte de communication avec le combiné d'instruments",
};

const FAMILLES = { P: "Groupe motopropulseur", C: "Châssis", B: "Carrosserie", U: "Réseau / communication" };

export function libelleDefaut(code) {
  if (DEFAUTS[code]) return DEFAUTS[code];
  // Le 2e caractère 1 ou 3 désigne un code propre au constructeur (SAE J2012).
  const constructeur = code[1] === "1" || code[1] === "3";
  const famille = FAMILLES[code[0]] || "Inconnu";
  return constructeur
    ? `${famille} : code spécifique constructeur (voir module marque)`
    : `${famille} : code générique (libellé non répertorié)`;
}

export function estDefautFAP(code) {
  return /^P(2002|2458|2459|2463|242F|244[AB]|245[2-5]|2031|2032|2033|2080|0470|0471)$/.test(code);
}
