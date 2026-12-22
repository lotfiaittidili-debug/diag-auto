// Tests antipollution (« readiness monitors ») : PID 01, octets B, C, D (SAE J1979).
// Utile avant le contrôle technique : tous les tests disponibles doivent être « terminés ».

const CONTINUS = ["Ratés de combustion", "Système d'alimentation", "Composants"];
const ESSENCE = ["Catalyseur", "Catalyseur chauffé", "Système d'évaporation", "Air secondaire", "Climatisation (obsolète)", "Sondes lambda", "Chauffage sondes lambda", "EGR / VVT"];
const DIESEL = ["Catalyseur NMHC", "NOx / SCR (AdBlue)", "Réservé", "Pression de suralimentation", "Réservé", "Capteurs gaz d'échappement", "Filtre à particules (FAP)", "EGR / VVT"];

/** @param {number[]} o octets A, B, C, D de la réponse au PID 01 */
export function decoderMoniteurs(o) {
  const [A, B, C, D] = o;
  const diesel = !!(B & 0x08);
  const liste = [];
  CONTINUS.forEach((nom, i) => {
    if (B & (1 << i)) liste.push({ nom, termine: !(B & (0x10 << i)), continu: true });
  });
  (diesel ? DIESEL : ESSENCE).forEach((nom, i) => {
    if (nom === "Réservé" || nom.includes("obsolète")) return;
    if (C & (1 << i)) liste.push({ nom, termine: !(D & (1 << i)), continu: false });
  });
  return {
    voyant: !!(A & 0x80),
    nbDefauts: A & 0x7f,
    diesel,
    moniteurs: liste,
    prets: liste.every((m) => m.termine),
  };
}
