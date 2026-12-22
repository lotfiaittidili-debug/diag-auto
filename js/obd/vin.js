// Décodage du numéro de châssis (VIN, 17 caractères, ISO 3779).

const WMI = {
  ZFA: "Fiat", ZFC: "Fiat (utilitaires)", ZFF: "Ferrari", ZAR: "Alfa Romeo", ZLA: "Lancia", ZAP: "Piaggio", ZCF: "Iveco",
  "3C4": "Fiat / Chrysler (Mexique)", ZHW: "Lamborghini", ZAM: "Maserati",
  VF1: "Renault", VF3: "Peugeot", VF7: "Citroën", VR3: "Peugeot", VR1: "DS", VF6: "Renault (camions)", UU1: "Dacia",
  WVW: "Volkswagen", WV1: "Volkswagen utilitaires", WV2: "Volkswagen (bus)", WAU: "Audi", TRU: "Audi (Hongrie)", WBA: "BMW", WBS: "BMW M",
  WMW: "Mini", WDB: "Mercedes-Benz", WDD: "Mercedes-Benz", W1K: "Mercedes-Benz", WDF: "Mercedes-Benz (utilitaires)", W0L: "Opel", W0V: "Opel",
  TMB: "Škoda", VSS: "Seat", VWV: "Seat", WF0: "Ford (Allemagne)", SAJ: "Jaguar", SAL: "Land Rover", YV1: "Volvo",
  JTD: "Toyota", JT1: "Toyota", SB1: "Toyota (Royaume-Uni)", VNK: "Toyota (France)", JN1: "Nissan", SJN: "Nissan (Royaume-Uni)", VSK: "Nissan (Espagne)",
  JHM: "Honda", KMH: "Hyundai", TMA: "Hyundai (Tchéquie)", KNA: "Kia", U5Y: "Kia (Slovaquie)", JMZ: "Mazda", JS2: "Suzuki", TSM: "Suzuki (Hongrie)",
  KL1: "Chevrolet (Daewoo)", "1G1": "Chevrolet (USA)", "1FA": "Ford (USA)", "5YJ": "Tesla",
};

const PAYS = { Z: "Italie", V: "France / Espagne", W: "Allemagne", S: "Royaume-Uni", T: "Suisse / Tchéquie / Hongrie", U: "Roumanie / Slovaquie", Y: "Suède / Finlande", J: "Japon", K: "Corée du Sud", L: "Chine", "1": "États-Unis", "3": "Mexique" };

const ANNEES = "ABCDEFGHJKLMNPRSTVWXY123456789";

export function decoderVIN(vin) {
  if (!vin || vin.length !== 17) return null;
  const wmi = vin.slice(0, 3);
  const constructeur = WMI[wmi] || WMI[wmi.slice(0, 2) + "*"] || null;
  const c = vin[9];
  const i = ANNEES.indexOf(c);
  // Le code année se répète tous les 30 ans : on garde la date la plus récente non future.
  let annee = null;
  if (i >= 0) {
    annee = 1980 + i;
    while (annee + 30 <= new Date().getFullYear() + 1) annee += 30;
  }
  return {
    wmi,
    constructeur,
    pays: PAYS[vin[0]] || null,
    descripteur: vin.slice(3, 9),
    annee, // indicatif : les constructeurs européens n'utilisent pas toujours ce caractère
    usine: vin[10],
    serie: vin.slice(11),
    estFiat: ["ZFA", "ZFC", "ZAR", "ZLA", "3C4"].includes(wmi),
  };
}
