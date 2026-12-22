// Historique des diagnostics, conservé sur ce PC (stockage local du navigateur).
const CLE = "diagauto.historique";
const MAX = 500;

export function lire() {
  try { return JSON.parse(localStorage.getItem(CLE)) || []; } catch { return []; }
}

export function enregistrer(entree) {
  const liste = lire();
  liste.unshift({ date: new Date().toISOString(), ...entree });
  localStorage.setItem(CLE, JSON.stringify(liste.slice(0, MAX)));
}

export function vider() {
  localStorage.removeItem(CLE);
}
