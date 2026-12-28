// Pistes de diagnostic pour les codes les plus courants (diesel en priorité).
// Ce sont des causes fréquentes d'atelier, à vérifier dans l'ordre : pas une certitude.

const C = {
  FAP_SUIE: {
    causes: [
      "Trajets trop courts : le FAP n'a pas l'occasion de se régénérer",
      "Régénérations interrompues (moteur coupé pendant la régénération)",
      "Durites du capteur de pression différentielle fendues, bouchées ou inversées",
      "Vanne EGR encrassée ou turbo qui fume (excès de suie)",
      "Injecteur qui fuit ou bougie de préchauffage HS",
    ],
    actions: [
      "Vérifier les durites et le capteur de pression différentielle (valeur moteur coupé ≈ 0 kPa)",
      "Rouler 20 à 30 minutes à 2 500–3 000 tr/min sur voie rapide",
      "Si la charge reste élevée : régénération forcée à l'arrêt (onglet FAP)",
      "Contrôler le niveau d'huile : il monte en cas de régénérations ratées (gazole dans l'huile)",
    ],
  },
  FAP_CAPTEUR: {
    causes: ["Capteur de pression différentielle défectueux", "Durites débranchées, fendues ou inversées", "Connecteur oxydé ou faisceau abîmé"],
    actions: ["Lire la pression différentielle moteur coupé (doit être proche de 0)", "Contrôler les durites sur toute leur longueur", "Mesurer l'alimentation 5 V du capteur"],
  },
  FAP_EFFICACITE: {
    causes: ["FAP fissuré, percé ou vidé", "Capteur de pression différentielle qui sous-estime", "Fuite à l'échappement avant le FAP"],
    actions: ["Comparer la pression différentielle au ralenti et à 3 000 tr/min (elle doit augmenter nettement)", "Contrôler visuellement la sortie d'échappement (suie noire)"],
  },
  FAP_CENDRES: {
    causes: ["FAP en fin de vie : les cendres ne se brûlent pas", "Huile moteur non conforme (non « low SAPS »)", "Consommation d'huile anormale"],
    actions: ["Nettoyage du FAP par un spécialiste ou remplacement", "Après remplacement : réinitialiser l'apprentissage du FAP", "Utiliser l'huile préconisée par Fiat (norme 9.55535-S1/S2 selon moteur)"],
  },
  EGR: {
    causes: ["Vanne EGR encrassée ou bloquée", "Débitmètre d'air encrassé", "Fuite d'air entre débitmètre et turbo"],
    actions: ["Observer la commande EGR et le débit d'air en direct au ralenti", "Nettoyer ou remplacer la vanne EGR", "Contrôler les durites d'admission"],
  },
  TURBO: {
    causes: ["Durite de suralimentation percée ou déboîtée", "Électrovanne de commande turbo / capsule défaillante", "Géométrie variable grippée (encrassement)", "Fuite d'échappement avant turbo"],
    actions: ["Contrôler les durites et l'échangeur", "Comparer pression d'admission consigne / mesurée en accélération", "Tester l'électrovanne et la dépression de commande"],
  },
  RAMPE: {
    causes: ["Filtre à gazole colmaté", "Pompe de gavage ou haute pression faible", "Régulateur de pression ou capteur défectueux", "Prise d'air dans le circuit de gazole"],
    actions: ["Remplacer le filtre à gazole", "Lire la pression de rampe en direct au démarrage et en accélération", "Test de retour injecteurs"],
  },
  DEBITMETRE: {
    causes: ["Débitmètre encrassé ou HS", "Fuite d'air après le débitmètre", "Connecteur oxydé"],
    actions: ["Lire le débit d'air au ralenti (≈ 8–12 g/s sur 1.3/1.6 MultiJet) et en accélération", "Contrôler les durites d'admission", "Remplacer le débitmètre si incohérent"],
  },
  PRECHAUFFAGE: {
    causes: ["Bougie de préchauffage coupée", "Boîtier de préchauffage défectueux", "Faisceau"],
    actions: ["Mesurer la résistance de chaque bougie (≈ 0,5 à 2 Ω)", "Contrôler l'alimentation du boîtier"],
  },
  TENSION: {
    causes: ["Batterie faible", "Alternateur défaillant", "Mauvaise masse"],
    actions: ["Mesurer la tension moteur arrêté (≥ 12,4 V) et tournant (13,8 à 14,6 V)", "Contrôler cosses et tresses de masse"],
  },
  RESEAU: {
    causes: ["Calculateur non alimenté (fusible)", "Faisceau CAN endommagé", "Batterie faible pendant le démarrage"],
    actions: ["Vérifier les fusibles du calculateur concerné", "Effacer puis relire : un défaut ancien peut venir d'une batterie déchargée"],
  },
  RATES: {
    causes: ["Injecteur défectueux", "Compression faible", "Bougie de préchauffage (démarrage à froid)"],
    actions: ["Lire les corrections de débit injecteurs (diagnostic constructeur)", "Test de compression"],
  },
  HUILE: {
    causes: [
      "Niveau d'huile trop bas ou huile trop diluée (gazole dans l'huile après des régénérations ratées)",
      "Capteur de pression d'huile défectueux ou connecteur oxydé (cause la plus fréquente)",
      "Huile de mauvaise viscosité ou filtre à huile colmaté",
      "Vraie baisse de pression : pompe à huile, crépine bouchée, usure moteur",
    ],
    actions: [
      "AVANT TOUT : vérifier le niveau d'huile à la jauge, moteur à plat et arrêté depuis 5 minutes",
      "Si le voyant rouge d'huile s'allume ou si le moteur fait du bruit : couper le moteur, ne pas rouler",
      "Pas de régénération FAP tant que ce défaut n'est pas compris (le moteur monte en régime et chauffe)",
      "Contrôler le connecteur du capteur, puis faire mesurer la pression réelle au manomètre",
    ],
  },
};

const TABLE = [
  [/^P052[0-4]$/, C.HUILE],
  [/^P1206$/, C.FAP_SUIE],
  [/^P(2463|2458|2459|244B)$/, C.FAP_SUIE],
  [/^P(2452|2453|2454|2455|244A|0470|0471)$/, C.FAP_CAPTEUR],
  [/^P2002$/, C.FAP_EFFICACITE],
  [/^P242F$/, C.FAP_CENDRES],
  [/^P040[0-6]$/, C.EGR],
  [/^P(0045|0234|0235|0299|2263)$/, C.TURBO],
  [/^P(0087|0088|0093|0190|0191)$/, C.RAMPE],
  [/^P010[0-3]$/, C.DEBITMETRE],
  [/^P(0380|0381|0670|067[1-9])$/, C.PRECHAUFFAGE],
  [/^P056[0-3]$/, C.TENSION],
  [/^U/, C.RESEAU],
  [/^P030[0-8]$/, C.RATES],
];

export function conseilsPour(code) {
  const base = code.slice(0, 5);
  for (const [re, c] of TABLE) if (re.test(base)) return c;
  return null;
}
