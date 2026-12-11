// Vue Live : fonctions pures (ce qui a changé, dessin, courbe de débit, âge) et la boucle de sondage. Aucun accès au DOM.
import { cheminsDoses, longueurChemin } from "../atelier/modele.js";
import { courbe } from "../atelier/profils.js";

const DIRECT_S = 60;                     // au-delà, plus personne n'est en train de construire
const L = 160, H = 40;                   // taille de la courbe de débit

const LANCEUR = "Lancer-MCP-VFR.command";
const LANCEUR_WINDOWS = "Lancer-MCP-VFR.bat";
// Guide affiché dans la vue Live à qui découvre l'application (aucune recette, ou sur demande).
export const GUIDE = {
  lanceur: LANCEUR,
  titre: "Watch Claude build a recipe",
  intro: "Describe a dispensing test to Claude in plain words, and the shapes appear on this page as Claude adds them. "
    + "Claude only writes recipes: it cannot move the robot. You open the recipe and run it yourself.",
  etapes: [
    "Once per computer, on the computer that runs this app: open the Claude app, click the Code tab, paste the text below "
      + "and press Enter. Claude does the installation; accept when it asks for permission.",
    "Quit Claude completely, reopen it and start a new conversation.",
    "Ask Claude, for example:",
  ],
  exemple: "Create a recipe with a 60 mm square bead, then a circle with sinusoidal flow inside it.",
  note: "There is no server to keep running: Claude starts the connection by itself whenever it needs it.",
};

// Texte que l'utilisateur colle dans Claude (onglet Code) : Claude exécute l'installation à sa place.
// Windows : le .bat crée un environnement séparé (.venv-mcp), celui de l'application n'est pas touché.
export function texteInstallation({ dossier, windows }) {
  const entree = windows
    ? { command: `${dossier}\\.venv-mcp\\Scripts\\python.exe`, args: ["-m", "serveur_mcp"], env: { PYTHONPATH: `${dossier}\\webapp` } }
    : { command: `${dossier}/${LANCEUR}` };
  const lanceur = windows ? `${dossier}\\${LANCEUR_WINDOWS}` : `${dossier}/${LANCEUR}`;
  const etapes = [`Run: "${lanceur}" --install\n   (the first time it downloads about 220 MB)`];
  const config = windows ? "%APPDATA%\\Claude\\claude_desktop_config.json" : "~/Library/Application Support/Claude/claude_desktop_config.json";
  etapes.push(
    `Add the server to the Claude desktop app: in ${config}, under "mcpServers", add\n   "vfr-recettes": ${JSON.stringify(entree)}\n   Keep everything already in the file.`,
    "Tell me when it is done, so I can quit and reopen Claude.",
  );
  return [
    `Please connect the VFR Robot recipe tools (an MCP server named "vfr-recettes") to Claude on this ${windows ? "Windows PC" : "Mac"}.`,
    `The project folder is: ${dossier}`,
    "",
    ...etapes.map((e, i) => `${i + 1}. ${e}`),
    "",
    "I am not a developer: if something fails, explain it in simple words.",
  ].join("\n");
}

const fini = (v) => typeof v === "number" && Number.isFinite(v);
const arrondi = (v) => Math.round(v * 10) / 10;
const points = (chemin) => (Array.isArray(chemin) ? chemin.filter((p) => Array.isArray(p) && fini(p[0]) && fini(p[1])) : []);

// Id de l'élément ajouté ou modifié entre deux lectures (le dernier s'il y en a plusieurs) ; null si rien n'a changé.
export function elementChange(avant, apres) {
  const elements = (apres?.elements || []).filter(Boolean);
  if (!avant || avant.id !== apres?.id) return elements.at(-1)?.id ?? null;
  const connus = new Map((avant.elements || []).filter(Boolean).map((e) => [e.id, JSON.stringify(e)]));
  return elements.filter((e) => connus.get(e.id) !== JSON.stringify(e)).at(-1)?.id ?? null;
}

function chemins(element, elements) {
  try { return cheminsDoses(element, elements); } catch { return [element.chemin]; }   // remplissage abîmé : le contour seul
}

// SVG du plateau en mm (proportions conservées). Classes `tr` / `pt`, plus `nouveau` sur l'élément mis en évidence.
export function dessinSvg(recette, plateau, idNouveau) {
  const { largeur, profondeur } = plateau;
  const r = Math.max(largeur, profondeur) / 90;
  const elements = (recette?.elements || []).filter(Boolean);
  const corps = [];
  const f = recette?.image_fond;
  if (f && /^[0-9a-f]{16}$/.test(f.id) && fini(f.u) && fini(f.v) && fini(f.largeur_mm)) {
    // la hauteur de l'image n'est pas connue ici : boîte très haute, « meet » l'ajuste à la largeur et la centre
    const l = f.largeur_mm, h = 100 * l;
    corps.push(`<image href="/api/images/${f.id}" x="${arrondi(f.u - l / 2)}" y="${arrondi(f.v - h / 2)}" width="${arrondi(l)}" height="${arrondi(h)}" preserveAspectRatio="xMidYMid meet" opacity="0.5"/>`);
  }
  for (const e of elements) {
    const marque = idNouveau && e.id === idNouveau ? " nouveau" : "";
    if (e.type === "point" && fini(e.x) && fini(e.y)) {
      corps.push(`<circle class="pt${marque}" cx="${arrondi(e.x)}" cy="${arrondi(e.y)}" r="${arrondi(r)}"/>`);
    } else if (e.type === "cordon" && Array.isArray(e.chemin)) {
      for (const chemin of chemins(e, elements)) {
        const pts = points(chemin);
        if (pts.length < 2) continue;
        corps.push(`<path class="tr${marque}" d="${pts.map((p, i) => `${i ? "L" : "M"}${arrondi(p[0])} ${arrondi(p[1])}`).join("")}"/>`);
      }
    }
  }
  return `<svg viewBox="0 0 ${arrondi(largeur)} ${arrondi(profondeur)}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Recipe on the table">${corps.join("")}</svg>`;
}

// Chemins dosés de la recette, un par cordon (ou par passe de remplissage) et par point : [{id, chemin}].
export function cheminsLive(elements) {
  const tous = (elements || []).filter(Boolean), sortie = [];
  for (const e of tous) {
    if (e.type === "point" && fini(e.x) && fini(e.y)) sortie.push({ id: e.id, chemin: [[e.x, e.y]] });
    else if (e.type === "cordon" && Array.isArray(e.chemin)) {
      for (const chemin of chemins(e, tous)) { const pts = points(chemin); if (pts.length > 1) sortie.push({ id: e.id, chemin: pts }); }
    }
  }
  return sortie;
}

// Les mêmes, posés sur la pièce (`reponses` = hauteurs rendues par le serveur) au format de la vue 3D ; le dernier en orange.
export function cordonsLive(liste, reponses, idNouveau, poser) {
  return liste.map((c, i) => {
    const pts = (reponses[i]?.points || []).map(([u, v, h]) => poser(u, v, h));
    return { troncon: i, type: pts.length < 2 ? "dwell" : "dose", points: pts, couleurs: pts.map(() => (c.id === idNouveau ? "#E8890C" : "#14a06f")) };
  }).filter((c) => c.points.length);
}

export const MONTEE_MS = 2500, ETAPE_MS = 900;
// Où en est la construction à l'écran après `t` ms, pour une pièce à `n` étapes : la première forme monte du plateau comme
// une impression, puis les suivantes apparaissent une à une. `etape` null = la pièce finie.
export function construction(t, n) {
  if (t < MONTEE_MS) return { etape: n > 1 ? 0 : null, montee: t / MONTEE_MS, fini: false };
  const k = 1 + Math.floor((t - MONTEE_MS) / ETAPE_MS);
  return k < n - 1 ? { etape: k, montee: 1, fini: false } : { etape: null, montee: 1, fini: true };
}

// Débit le long d'un cordon qui a un profil (0 à 10 V) ; null s'il n'y a rien à tracer.
export function courbeSvg(element) {
  if (element?.type !== "cordon" || !element.profil) return null;
  let valeurs;
  try { valeurs = courbe(element.profil, longueurChemin(points(element.chemin)), 200); } catch { return null; }
  if (!valeurs.every(([, v]) => fini(v))) return null;
  const pts = valeurs.map(([f, v]) => `${arrondi(f * L)},${arrondi(H - (Math.min(10, Math.max(0, v)) / 10) * H)}`).join(" ");
  return `<svg viewBox="0 0 ${L} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Flow along the bead, 0 to 10 V"><polyline points="${pts}"/></svg>`;
}

export function age(modifie, maintenant) {
  const t = Date.parse(modifie);
  if (!Number.isFinite(t)) return { texte: "", direct: false };
  const s = Math.max(0, Math.round((maintenant - t) / 1000));
  const texte = s < 2 ? "updated just now" : s < 60 ? `updated ${s} s ago` : s < 3600 ? `updated ${Math.floor(s / 60)} min ago`
    : s < 86400 ? `updated ${Math.floor(s / 3600)} h ago` : `updated ${Math.floor(s / 86400)} d ago`;
  return { texte, direct: s < DIRECT_S };
}

// À l'ouverture de la page, la dernière recette n'est montrée que si elle est en train d'être construite : sinon sa date est
// retenue et la page attend une recette modifiée après (les dates ISO du serveur se comparent comme du texte).
export const aIgnorer = (lue, maintenant) => (lue && !age(lue.modifie, maintenant).direct ? String(lue.modifie) : null);
export const dejaLa = (lue, repere) => repere !== null && String(lue.modifie) <= repere;

// Lit, rend, attend, recommence : jamais deux lectures en même temps ; une erreur est rendue et la boucle continue.
export function sonder(lire, rendre, delaiMs) {
  let fini_ = false, minuteur = null;
  async function tour() {
    let valeur, erreur = null;
    try { valeur = await lire(); } catch (e) { erreur = e; }
    if (fini_) return;
    try { rendre(valeur, erreur); }
    finally { minuteur = setTimeout(tour, delaiMs); }
  }
  tour();
  return () => { fini_ = true; clearTimeout(minuteur); };
}
