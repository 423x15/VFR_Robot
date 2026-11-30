# 08 — Leçons et pièges rencontrés

← [Index](README.md) · précédent : [07 Démarrage](07-demarrage-exploitation.md) · suite : [09 Refonte](09-refonte-webapp.md)

À relire avant de refaire la webapp : chaque ligne est un bug réel, avec sa cause.

## Sources d'information
- Une réponse d'IA généraliste sur un protocole matériel **n'est pas une source**. NotebookLM interrogeant le vrai manuel est utile mais ses détails numériques
  (longueurs, offsets) sont **toujours** à recalculer puis à essayer : ex. « longueur des données » alors que c'est la **longueur de la trame entière**.
  Méthode qui a marché : recalculer les SUM/longueurs de l'exemple fourni, tester en lecture, puis en petit mouvement, avec l'opérateur présent.

## Protocole robot
| Problème | Cause | Correction |
|---|---|---|
| B1 « mode 04 » | offsets décalés : `mode(2) sous-mode(2) canal(2)…` ; 04 était le canal | `decoder_b1` |
| R1 en timeout | on attendait accusé+final ; R1 répond **une seule fois** | `_requete` pour R1 |
| 2ᵉ connexion refusée | le robot n'accepte qu'**une** connexion | service propriétaire unique ; fermer l'ancienne **avant** d'ouvrir la nouvelle |
| R3 bloqué indéfiniment | refus immédiat `r3FFFF` (mode 01) non traité | première réponse minuscule `FFFF` = finale |
| Action « en cours » à vie après R4 | le robot n'envoie jamais la réponse finale | `DELAI_APRES_R4` : interrompue 2 s après `r40000` |
| Réponses périmées confondues | réponses tardives (R4, R1) arrivent après | `_requete` jette les trames qui ne correspondent pas |
| Mouvements saccadés (M2/M3) | arrêt à la fin de chaque commande | **M7** |
| Approche brutale | M1 = vitesse maximale du robot | approche M2 lente |
| Position vide pendant une action | liaison occupée | pré-lecture avant l'action + `perime` ; position **estimée** pendant le tracé |

## Tracé
| Problème | Cause | Correction |
|---|---|---|
| Suivi affiché ≠ réalité | **index** de points de la trajectoire simplifiée appliqués aux points du canvas | positions en mm (événement `pos`) |
| Dosage lancé avant le premier mouvement | ordre des appels | approche sans dosage puis `au_depart` |
| Cordon décalé (démarre trop tard) | le premier flash n'arrivait qu'après 4 s | premier flash immédiat + `pre_dosage_s` |
| Doseur tourne dans le vide à l'arrivée | flashs de 5 s ; fin du dosage conditionnée à la réponse du robot (tardive) | flashs 0,6 s, arrêt à l'arrivée estimée, relecture du relais |
| Courbes en dizaines de segments | tremblement de la main + simplification Douglas-Peucker puis ajustement d'arcs | ré-échantillonnage + lissage + tolérance 0,8 + comparaison arc/ligne |
| Dessin en miroir | Y du canvas vers le bas, Y du robot inversé | `inverser_y` |
| Consigne de débit sur la mauvaise voie | on a cru le fil vert sur AO1 (doc), le doseur ne tournait plus | **le doseur tourne avec AO5** : `AO_DEBIT = 5` ; tester avec le code qui marchait avant de croire la doc |
| `joindre` d'un thread jamais démarré | thread du flash non lancé si le robot n'atteint pas le départ | garde `is_alive()` |

## Ordre / ergonomie
- Checklist : « Armer » après « Init » alors que R0 exige l'armement → inverser l'ordre.
- Choix du doseur impossible à changer après « simulation » → bouton **Reconnecter** + fermeture de l'ancien port.
- Une étape verte ne doit jamais venir d'une case cochée à la main : toujours lire l'état réel.

## Outillage de développement (Windows / Claude Code)
- Heredocs bash longs avec guillemets/`\n` cassés (f-strings multi-lignes, `EOF` mal interprétés) : écrire les scripts de patch avec l'outil d'écriture de fichier.
- `uvicorn --reload` interdit : il relance le process et rompt la connexion unique au robot / le port COM.
- `httpx` est requis par `starlette.testclient` (ajouté à `requirements.txt`).
- Un test qui appelle `connecter` sans IP peut ouvrir une **vraie** connexion au robot si celui-ci est allumé : toujours simuler `ServiceRobot` dans les tests.
- `config.json` est réécrit par l'interface (cases, vitesse) : vérifier `git diff` avant de commiter pour ne pas écraser un réglage de banc par une valeur par défaut.

## Session du 2026-11-30 (usage réel, diagnostic, hygiène)
| Problème | Cause | Correction / leçon |
|---|---|---|
| Refus `FFFF` du robot incompréhensible | réponse générique ; le message conseillait de vérifier le mode alors que le robot était en standby | relire `B1` + `F1`/`F2` **au moment du refus** et les afficher ; enregistrer le tronçon refusé pour le rejouer. **Rendre le diagnostic possible avant de corriger** |
| Cause supposée (virages) ≠ cause réelle (vitesse) | deux hypothèses simultanées | garder la correction de précaution, l'annoncer comme telle, ne pas conclure sans essai |
| « PC pas sur le bon réseau » alors que si | le robot ne répondait pas (ARP incomplet) : Windows retombait sur le Wi-Fi | le message doit viser la cause, pas le symptôme (piste : distinguer « pas de route » de « voisin muet ») |
| Éléments flottants masquant le plateau | `position: absolute` sur le plateau | grille dédiée (`grid-template-rows`) ; sur écran large, colonnes latérales choisies par un `ResizeObserver` qui compare la taille obtenue |
| Plateau déformé quand le cadre est étroit | `height: 100%` + `max-width: 100%` + `aspect-ratio` se contredisent | `container-type: size` et `width: min(100cqw, 100cqh * ratio)` |
| Bloc masqué qui décale toute la grille | un élément `display: none` change le placement automatique | placer explicitement les colonnes / rangées |
| `hidden` sans effet | une classe qui fixe `display` l'emporte sur l'attribut | utiliser `style.display` (ou `[hidden] { display: none !important }`) |
| Z calibré non repris | recette mémorisée dans le navigateur, config lue une seule fois | comparer à la dernière valeur vue + relecture périodique |
| Boucle de messages invisible aux tests | — | **ouvrir la page dans le navigateur** avant de conclure ; ne pas cocher soi-même une case de sécurité pour « tester » |
| Journal du serveur illisible | sondage d'état chaque seconde | filtre `logging.Filter` sur l'accès `/api/etat` |
| Heredoc bash cassé (guillemets) | f-strings et apostrophes | écrire le script dans un fichier ; **outil de remplacement qui vérifie que chaque ancien texte existe** |
| Message utilisé comme condition | `"erreur robot" in str(exc)` dans le pilote | traduire / modifier le texte **et** la condition ensemble ; les tests le détectent |
| `config.json` modifié à chaque commit | réglages du banc réécrits par l'interface | sorti du suivi git ; défauts dans le code |
| Port COM déjà ouvert pendant un diagnostic | le serveur de l'utilisateur tient COM5 | ne pas sonder un port en parallèle d'un serveur qui tourne |
