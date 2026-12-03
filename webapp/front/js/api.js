// Client HTTP normalisé : toute erreur devient une ErreurApi {code, message, aide, statut} lisible par l'interface.
export class ErreurApi extends Error {
  constructor(message, { code, aide = null, statut = 0 }) {
    super(message);
    this.name = "ErreurApi";
    this.code = code;
    this.aide = aide;
    this.statut = statut;
  }
}

function messageDepuis(detail, statut) {
  if (typeof detail === "string" && detail) return detail;
  if (Array.isArray(detail) && detail.length) return detail.map((d) => d.msg || String(d)).join(" ; ");
  return "Error " + statut;
}

export async function appeler(url, options = {}, fetchImpl = globalThis.fetch) {
  const init = { method: options.methode || "GET", headers: {} };
  if (options.corps !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.corps);
  }
  if (options.brut !== undefined) {                 // fichier envoyé tel quel (import d'une pièce)
    init.headers["Content-Type"] = "application/octet-stream";
    init.body = options.brut;
  }
  let minuteur = null;
  if (options.delaiMs) {                      // requête annulée si le serveur ne répond pas à temps
    const controle = new AbortController();
    init.signal = controle.signal;
    minuteur = setTimeout(() => controle.abort(), options.delaiMs);
  }
  let reponse;
  try {
    reponse = await fetchImpl(url, init);
  } catch (e) {
    if (minuteur) clearTimeout(minuteur);
    throw new ErreurApi("Server unreachable", {
      code: "reseau",
      aide: "Check that the server is running and that this device is on the same network.",
    });
  }
  if (minuteur) clearTimeout(minuteur);
  let corps = null;
  try { corps = await reponse.json(); } catch (e) { /* réponse sans JSON */ }
  if (reponse.ok) return corps;
  if (reponse.status === 401) {
    throw new ErreurApi(messageDepuis(corps && corps.detail, 401), {
      code: "acces", aide: "Sign in again with the access code.", statut: 401,
    });
  }
  throw new ErreurApi(messageDepuis(corps && corps.detail, reponse.status), {
    code: "http_" + reponse.status, statut: reponse.status,
  });
}
