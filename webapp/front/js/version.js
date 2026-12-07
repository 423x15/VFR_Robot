// Version du contrat page / serveur attendue par cette page (voir VERSION_API dans webapp/api/etat.py).
export const VERSION_API = 2;

// Message à afficher si le serveur qui répond est plus ancien que la page (null si tout va bien ou état inconnu).
export function alerteVersion(etat) {
  if (!etat || etat.version_api === VERSION_API) return null;
  return "The server is out of date: close the server window and start the app again (Lancer-VFR-Robot).";
}
