// Banc › Réseau et câblage : IP du robot et tests de connexion (lectures seules).
import { el } from "../../dom.js";

const TESTS = [["robot", "Tester le robot"], ["doseur", "Tester le doseur"]];

export function monter(conteneur, { appeler }) {
  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Réseau et câblage"));
  const ip = el("p", "", "IP du robot : …");
  const boutons = el("div", ""); boutons.style.cssText = "display:flex;gap:8px;margin:12px 0";
  const sortie = el("div", "");
  carte.append(ip, boutons, sortie, el("p", "hint", "Schéma de câblage et dépannage : fichier docs/11-branchements.md du projet."));
  conteneur.replaceChildren(carte);

  appeler("/api/config").then((c) => { ip.textContent = "IP du robot : " + c.robot_ip + " (modifiable dans la mise en route)"; }).catch(() => {});

  async function tester(noms) {
    sortie.replaceChildren();
    for (const nom of noms) {
      try {
        const r = await appeler("/api/diagnostic/" + nom, { methode: "POST" });
        for (const t of r.resultats) {
          const ligne = el("div", "step");
          const texte = el("div", "", t.titre); texte.append(el("small", "", t.detail + (t.aide ? " — " + t.aide : "")));
          const [classe, mot] = t.etat === "ok" ? ["b-ok", "OK"] : t.etat === "non_teste" ? ["b-warn", "Non testé"] : ["b-err", "Échec"];
          ligne.append(el("span", "n", ""), texte, el("span", "badge " + classe, mot));
          sortie.append(ligne);
        }
      } catch (e) {
        sortie.append(el("div", "alerte err", `Test ${nom} impossible : ${e.message} (connecter d'abord dans « Mise en route »).`));
      }
    }
  }
  for (const [nom, libelle] of TESTS) {
    const b = el("button", "btn sm", libelle); b.type = "button"; b.addEventListener("click", () => tester([nom])); boutons.append(b);
  }
  const tout = el("button", "btn sm pri", "Tout tester"); tout.type = "button"; tout.addEventListener("click", () => tester(["robot", "doseur"]));
  boutons.append(tout);
  return () => {};
}
