// Écrit tests/fixtures/texte-parite.json : ce que traitsTexte (JavaScript) produit pour quelques messages. Le test Python
// (tests/test_mcp_texte.py) exige que le MCP donne les mêmes tracés. À relancer si la police ou la mise en page change :
//   cd webapp && node front/tests/generer-parite-texte.mjs
import fs from "node:fs";
import { traitsTexte } from "../js/pages/atelier/texte.js";

export const CAS = [
  { message: "HELLO, WORLD!", hauteur_mm: 30 },
  { message: "Été à 9h?\nOK", hauteur_mm: 12 },
  { message: "VISCOTEC 2026 (A/B) +-':Q J,", hauteur_mm: 12 },
].map((c) => ({ ...c, origine: [10, 20] }));

if (import.meta.url === new URL(process.argv[1], "file://").href) {
  const sortie = CAS.map((c) => ({ ...c, resultat: traitsTexte(c.message, { origine: c.origine, hauteur_mm: c.hauteur_mm }) }));
  fs.writeFileSync(new URL("../../tests/fixtures/texte-parite.json", import.meta.url), JSON.stringify(sortie));
  console.log(`${sortie.length} cas écrits`);
}
