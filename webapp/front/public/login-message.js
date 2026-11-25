// Message d'erreur de la page de code d'accès (logique pure). statut 0 = le serveur n'a pas répondu.
export function messageDepuisReponse(statut, corps) {
  if (statut === 0) return "Serveur injoignable : vérifier que l'appareil est sur le même réseau que le banc.";
  if (statut === 429) return "Trop d'essais : attendre quelques minutes avant de réessayer.";
  if (statut === 401) return "Code incorrect.";
  return (corps && corps.detail) || "Erreur " + statut;
}
