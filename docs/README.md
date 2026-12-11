# Documentation du projet VFR Robot

Banc de dosage **preeflow eco-PEN** (contrôleur **EC200 2.0**, ancien modèle plug'n'dose) monté sur un **robot de table Janome JR3303N-BC**, piloté depuis un PC Windows
par une webapp (FastAPI + JS vanilla). Usage : démos clients ViscoTec France et essais de dosage (points, cordons, suivi de forme).
Langue : documentation et code en français, **interface et messages affichés en anglais** (depuis le 2026-11-30). Dernière mise à jour : 2026-12-03 (dessin sur pièce STL en relief et corrections de sécurité, en simulation ; état au 2026-11-30 : nouveau front complet en simulation : Atelier, Recettes, mode démo, suivi du stylet ; tracé continu M7 validé sur le robot réel le 2026-11-18 ; interface en anglais ; dépôt assaini).

Cette documentation décrit ce qui est établi (testé sur le matériel), ce qui ne l'est pas, et les pièges déjà rencontrés.
**Prochaine étape → [`superpowers/PLAN-REFONTE-ET-VERIFICATION.md`](superpowers/PLAN-REFONTE-ET-VERIFICATION.md)** ; **contexte pour reprendre → [`superpowers/REPRISE.md`](superpowers/REPRISE.md)** ;
**ce qu'il reste à essayer avec le robot réel → [`superpowers/BANC-A-TESTER.md`](superpowers/BANC-A-TESTER.md)** (la seule liste d'essais).

## Sommaire

| Fichier | Contenu |
|---|---|
| [01-architecture.md](01-architecture.md) | Vue d'ensemble : dossiers, couches, threads, propriétaires des connexions |
| [02-janome-protocole.md](02-janome-protocole.md) | Protocole Ethernet du robot : trames, commandes, encodage des positions, M1/M2/M3/M7 |
| [03-janome-comportements.md](03-janome-comportements.md) | Comportements **constatés** sur le robot réel (R4, pause, R1…), conditions, états B1 |
| [04-doseur.md](04-doseur.md) | Doseur : Modbus, relais, sortie 0-10 V, câblage, règles de sécurité, flashs |
| [05-trace-cordon.md](05-trace-cordon.md) | Pipeline complet d'un cordon : du dessin au robot et au doseur, arrêt, retour 0/0/0 |
| [06-webapp-api.md](06-webapp-api.md) | Routes HTTP, événements SSE, `config.json`, pages |
| [07-demarrage-exploitation.md](07-demarrage-exploitation.md) | Mise en route du banc, check-list de démarrage, dépannage |
| [08-lecons-pieges.md](08-lecons-pieges.md) | Bugs et erreurs rencontrés, causes, corrections |
| [09-refonte-webapp.md](09-refonte-webapp.md) | Recommandations de refonte et ce qui en est déjà fait |
| [10-points-ouverts.md](10-points-ouverts.md) | Questions techniques ouvertes (robot, doseur) |
| [11-branchements.md](11-branchements.md) | Guide de câblage |
| [12-journal-du-projet.md](12-journal-du-projet.md) | **Journal du projet** : chronologie, décisions, cas d'étude, limites, comment présenter (support portfolio) |
| [14-serveur-mcp.md](14-serveur-mcp.md) | **Serveur MCP** : Claude crée et cherche des recettes en simulation, à partir de mots, d'images ou de photos (sans accès au robot) |

### Suivi et conception (`superpowers/`)
| Fichier | Contenu |
|---|---|
| [superpowers/PLAN-REFONTE-ET-VERIFICATION.md](superpowers/PLAN-REFONTE-ET-VERIFICATION.md) | **Prochaine étape** : plan en cours, phases A à E |
| [superpowers/REPRISE.md](superpowers/REPRISE.md) | Contexte : avancement, comment reprendre, acquis, pièges, dette connue |
| [superpowers/specs/2026-11-25-refonte-frontend-design.md](superpowers/specs/2026-11-25-refonte-frontend-design.md) | **Spécification du nouveau front** (le plan principal, § 12 = découpage) |
| [superpowers/specs/2026-11-26-execution-multi-elements-design.md](superpowers/specs/2026-11-26-execution-multi-elements-design.md) · [2026-11-25-config-jog-calibration-design.md](superpowers/specs/2026-11-25-config-jog-calibration-design.md) | Designs des étapes déjà livrées |
| [superpowers/conformite/](superpowers/conformite/) | Preuves : ce qui a été vérifié par rapport à la maquette/spec, écarts, mineurs reportés |
| [superpowers/BANC-A-TESTER.md](superpowers/BANC-A-TESTER.md) | Liste unique des essais à faire avec le robot réel |
| [superpowers/plans/](superpowers/plans/) | Plans d'implémentation passés (archives, cases non tenues à jour) |
| [superpowers/CORRECTIONS-A-FAIRE.md](superpowers/CORRECTIONS-A-FAIRE.md) | Archive : retours du 2026-12-01, traités |
| [maquette/maquette.html](maquette/maquette.html) | Maquette (4 écrans, thèmes clair/sombre, mode démo) |

Présentation du projet (captures, architecture, démarrage) : [`../README.md`](../README.md). Documents de contexte : [`../CLAUDE.md`](../CLAUDE.md) (contexte projet + historique détaillé des essais robot), [`../banc-dosage/GUIDE.md`](../banc-dosage/GUIDE.md), [`../webapp/CLAUDE.md`](../webapp/CLAUDE.md).

## Niveaux de confiance utilisés dans les docs
- ✅ **Validé sur le matériel** : essayé pour de vrai, résultat constaté.
- 🔶 **Validé en simulation / par test** seulement.
- ❓ **Hypothèse** : vient d'une source non vérifiée (NotebookLM, doc) ; ne pas s'y fier sans essai.

## Règles de sécurité à ne jamais perdre
1. Le robot ne bouge que **armé** explicitement par l'opérateur (zone dégagée, main sur l'arrêt d'urgence). L'arrêt d'urgence matériel reste la seule vraie sécurité.
2. Doseur : au démarrage et à la sortie tout est à zéro ; dosage toujours en flash court ; dosage et retrait jamais en même temps ; retrait plus court que le dosage.
3. Ne jamais envoyer `F8` (changement d'IP) ni `T3` (redémarrage) au robot.
