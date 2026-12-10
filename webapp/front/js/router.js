// Routeur par hash : « #/page » ou « #/page/sous-page ». Logique pure, sans accès au navigateur.
export const PAGES = ["atelier", "manuel", "recettes", "banc"];
export const SOUS_PAGES = {
  banc: ["miseenroute", "calibration", "hauteurs", "aiguille", "jonction", "reseau", "acces"],
  recettes: ["live"],
};

export function routeDepuisHash(hash) {
  const morceaux = String(hash || "").replace(/^#\/?/, "").split("/");
  const page = PAGES.includes(morceaux[0]) ? morceaux[0] : "atelier";
  const sous = page === morceaux[0] && (SOUS_PAGES[page] || []).includes(morceaux[1]) ? morceaux[1] : null;
  return { page, sous };
}

// Garde de navigation (mode démo) : tant qu'elle est active, seule l'Atelier est atteignable.
export const navigationBloquee = (route, garde) => !!garde && route.page !== "atelier";

export function hashPour(page, sous) {
  return "#/" + page + (sous ? "/" + sous : "");
}
