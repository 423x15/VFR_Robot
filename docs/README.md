# Documentation du projet VFR Robot

Banc de dosage **preeflow eco-PEN (plug'n'dose)** monté sur un **robot de table Janome JR3303N-BC**, piloté depuis un PC Windows
par une webapp (FastAPI + JS vanilla). Usage : démos clients ViscoTec France et essais de dosage (points, cordons, suivi de forme).
Langue du projet : français. Dernière mise à jour : 2026-11-18 (tracé continu M7 validé sur le robot réel).

Cette documentation sert de base pour **refaire une webapp propre** : elle décrit ce qui est établi (testé sur le matériel), ce qui
ne l'est pas, et les pièges déjà rencontrés.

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
| [09-refonte-webapp.md](09-refonte-webapp.md) | Recommandations pour la nouvelle webapp |
| [10-points-ouverts.md](10-points-ouverts.md) | Ce qui reste à valider ou à faire |

Documents plus anciens, toujours valables : [`../CLAUDE.md`](../CLAUDE.md) (contexte projet + historique détaillé des essais robot),
[`../banc-dosage/GUIDE.md`](../banc-dosage/GUIDE.md), [`../webapp/CLAUDE.md`](../webapp/CLAUDE.md), [`../TODO_PROCHAINE_SESSION_ROBOT.md`](../TODO_PROCHAINE_SESSION_ROBOT.md).

## Niveaux de confiance utilisés dans les docs
- ✅ **Validé sur le matériel** : essayé pour de vrai, résultat constaté.
- 🔶 **Validé en simulation / par test** seulement.
- ❓ **Hypothèse** : vient d'une source non vérifiée (NotebookLM, doc) ; ne pas s'y fier sans essai.

## Règles de sécurité à ne jamais perdre
1. Le robot ne bouge que **armé** explicitement par l'opérateur (zone dégagée, main sur l'arrêt d'urgence). L'arrêt d'urgence matériel reste la seule vraie sécurité.
2. Doseur : au démarrage et à la sortie tout est à zéro ; dosage toujours en flash court ; dosage et retrait jamais en même temps ; retrait plus court que le dosage.
3. Ne jamais envoyer `F8` (changement d'IP) ni `T3` (redémarrage) au robot.
