# Mode démo salon — conformité au design (plan 6, 2026-11-27)

Design : `../specs/2026-11-27-mode-demo-design.md` · plan : `../plans/2026-11-27-mode-demo.md` · spec mère § 7.2 · essais robot réel / iPad : `../BANC-A-TESTER.md` (section « Mode démo salon »).

Méthode : tests automatiques (`node --test`, `pytest`) + essai dans le navigateur contre le vrai serveur, **robot et doseur simulés**, souris uniquement. **Ni stylet, ni tactile, ni robot réel.**

| Exigence | État | Preuve |
|---|---|---|
| Ce n'est pas une page de plus : état « démo » de l'Atelier, sortie = Atelier tel quel | conforme | navigateur |
| Entrée : case « Zone dégagée » obligatoire, une fois pour la session ; refus pendant une exécution | conforme | navigateur ; `atelier-demo.test.mjs` (règles) |
| Écran : plateau seul, Effacer, Lancer, ARRÊT, rappel permanent, Quitter ; navigation, badges, outils, panneau masqués | conforme | navigateur (capture) |
| Un trait = un cordon libre, un appui bref = un point, tracé validé tout seul | conforme (souris) | `atelier-saisie.test.mjs` ; **stylet → banc** |
| Outils, raccourcis, sélection, suppression, Enregistrer, Essai à blanc inaccessibles | conforme | tests de la saisie ; `touche()` ; boutons masqués ; navigateur |
| Second pointeur / paume pendant un tracé sans effet | conforme (test) | `atelier-saisie.test.mjs` ; **paume réelle → banc** |
| Lancer en deux temps (4 s) ; Échap = ARRÊT | conforme | navigateur (`/api/execution`, `/api/stop`) |
| Sortie par appui long 2 s ; appui court sans effet | conforme (souris simulée) | navigateur ; `atelier-demo.test.mjs` ; **tactile → banc** |
| Sortie refusée pendant une exécution | conforme (unitaire) | `atelier-demo.test.mjs` ; non vu dans le navigateur (la simulation est trop courte) |
| Le dessin d'avant la démo revient ; rien du prospect n'est mémorisé ; rechargement en démo = retour à l'Atelier | conforme | `atelier-demo.test.mjs` ; navigateur (localStorage gardé à 1 élément) |
| Pression du stylet → débit | hors périmètre | idée suivante |

## Revue indépendante (sous-agent Opus) — une passe de corrections
Aucun constat critique. Trois Importants corrigés, test d'abord : la sortie par appui long aboutissait même si une exécution démarrait pendant l'appui (`peutValider` revérifié à l'échéance, appui annulé au verrou) ; un geste retour ou un lien sortait de la démo sans appui long (garde de navigation `garde.js` + `navigationBloquee`, `replaceState` vers `#/atelier`) ; Lancer confirmé après que le prospect a tracé pendant les 4 s (`suiteAppuiLancer` : le dessin changé annule la confirmation).
Suites : `node --test` 232, `pytest` 280.

## Mineurs reportés
Bouton « Mode démo » actif avant l'arrivée de `/api/config` (recette par défaut possible) ; Effacer actif pendant l'envoi du lancement ; `demo.entrer()` non idempotent / point parasite au double clic sur « Entrer » ; fenêtre d'entrée non modale au clavier ; paume avant stylet (ignorer les `touch` dès qu'un `pen` a été vu : à décider au banc) ; « Terminé » reste après Effacer, poignées du canvas visibles pendant l'exécution en démo ; pas de test DOM (câblage vérifié par essai navigateur seulement) ; rechargement de la page = sortie de démo (non bloquable : **Accès guidé iOS** à activer avant un salon).
