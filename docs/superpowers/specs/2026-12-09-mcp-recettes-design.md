# Serveur MCP « recettes » — design

Décisions prises avec Alexis le 2026-12-09. Statut : **à approuver** avant tout code.

## Pourquoi
Aujourd'hui, une expérience de dosage se construit à la main dans l'Atelier. L'équipe ViscoTec France reçoit des demandes client du type « cordon d'époxy de 2 mm autour d'un carré » ou « potting sur une pièce comme celle-ci » et veut :
1. **Créer l'expérience en simulation plus vite** : décrire la demande à Claude (« écris mon prénom avec un débit sinusoïdal »), qui produit une recette que l'équipe ouvre dans l'interface puis lance elle-même.
2. **Ne pas refaire un essai déjà fait** : retrouver la recette la plus proche déjà tournée et, si une vidéo publique existe, l'envoyer au client à la place d'un nouvel essai.

Le dépôt va devenir public ; il n'a aucune brique d'IA aujourd'hui.

## Objectifs
- Un serveur MCP **local** (Claude Desktop / Claude Code le lancent en stdio) qui crée, lit, modifie et cherche des recettes.
- Les recettes créées apparaissent dans la page Recettes existante ; « Open / Simulate / Run » ne change pas.
- Recherche de recettes proches par **similarité cosinus sur des embeddings** d'une description anonymisée (2 à 3 résultats).
- Chaque recette peut porter des **liens vidéo**, publics (YouTube, générique) ou privés (client).

## Non-objectifs
- Pas de SaaS, pas de comptes, pas de multi-utilisateur : une machine, ses propres recettes dans `webapp/data/` (déjà ignoré par git).
- Rien ne sort de la machine : pas d'API d'embedding distante, pas d'envoi de recettes. (Le modèle d'embedding est téléchargé une fois, rien n'est envoyé.)
- Pas d'hébergement ni d'API YouTube : on stocke seulement des URL.
- Pas de suppression de recette par le MCP (se fait dans l'interface).
- Pas de modèle « diamètre de cordon → tension de débit » : il n'existe pas dans le projet (voir Limites).

## Anti-objectifs (échec même si « ça marche »)
- **Le MCP peut atteindre le robot ou le doseur.** Il ne doit avoir aucun chemin vers le matériel, par construction.
- Un nom de client, ou un indice qui le désigne, dans un champ destiné à sortir (description, vidéo publique).
- Un second chemin d'exécution : tout lancement passe toujours par l'Atelier (règle de la spec des recettes).

## Contraintes
- **Sécurité robot inchangée** (`CLAUDE.md`). Le MCP n'importe jamais `services.robot`, `services.doseur`, `services.trajectoire` (exécution), `janome*`, `banc.*`, ni `webapp.api`. Un **test automatique** vérifie les imports du paquet MCP.
- Tout texte visible par un utilisateur est en **anglais** (messages du MCP, champs de l'interface). Docs et commentaires : libres.
- Dépendances : le SDK Python `mcp` et une bibliothèque d'embedding locale vont dans un **`requirements-mcp.txt` séparé** ; `requirements.txt` du banc ne change pas. Python ≥ 3.10.
- Réutiliser `webapp/services/recettes.py` (validation, écriture atomique, versions) ; ne pas dupliquer la validation.

## Approches considérées
| Sujet | Choix | Écarté, pourquoi |
|---|---|---|
| Accès aux recettes | **Fichiers JSON via `services/recettes.py`** | API HTTP de l'app : il faudrait l'app lancée, une session, et le MCP serait à un appel de `/api/execution` |
| Recherche | **Embeddings locaux + cosinus** (choix d'Alexis) | Champs structurés seuls : plus simples mais ratent les synonymes ; gardés comme complément (tags, produit) |
| Base | **Les fichiers de recettes restent la source de vérité** ; index de vecteurs **dérivé** et reconstructible | Base SQLite séparée : second endroit où les données peuvent diverger |

## Modèle de données (ajouts à la recette)
Champs **facultatifs**, absents des recettes existantes :
```
description          texte anonymisé, ≤ 500 car. : ce que l'essai montre, pas pour qui
application          texte court libre (« potting », « bead on a complex shape », « dots »…)
produit              texte court (« epoxy », « silicone »…)
diametre_cordon_mm   nombre 0.1–20, informatif
tags                 liste de mots courts
videos               liste de {url (http/https), visibilite: "publique" | "client", note}
```
- `videos[].visibilite = "client"` : vidéo tournée sur la vraie pièce du client, **jamais proposée** à un autre client. `"publique"` : essai générique (pièce imprimée en 3D, sans marque), publiée sur YouTube.
- `nom` peut contenir un nom de client : il n'entre **jamais** dans l'embedding.
- Modifier ces champs incrémente `version` comme tout enregistrement (le statut « testé en réel » retombe ; coût accepté, simple et cohérent).

## Recherche
- Texte embarqué = `description` + `application` + `produit` + `tags` (rien d'autre).
- Index `webapp/data/index-recettes/vecteurs.json` : `{modele, recettes: {id: {empreinte, vecteur}}}`. L'outil de recherche **resynchronise paresseusement** : il recalcule les recettes dont l'empreinte du texte a changé et retire celles supprimées. Ainsi une recette saisie à la main dans l'interface par un commercial est trouvée sans passer par le MCP.
- Cosinus en Python pur (quelques centaines de recettes au plus). Renvoie les **2-3 plus proches** avec leur score ; en dessous d'un **seuil**, il renvoie « rien de proche ». Claude juge ensuite et formule la réponse.
- Réponse par recette : id, nom, résumé (description, application, produit, diamètre), score, statut (testé en réel ou non), **vidéos publiques** (à envoyer) ; les vidéos « client » sont signalées « existe, ne pas envoyer ».
- Modèle : multilingue léger tournant sur CPU, sans PyTorch si possible (piste : `fastembed`, modèle multilingue ; **à vérifier à l'implémentation** : disponibilité, taille, comportement hors ligne). L'embedder est injectable : les tests utilisent un faux embedder déterministe ; un test « vrai modèle » est ignoré s'il est absent (la CI ne télécharge rien).

## Outils du MCP (v1)
| Outil | Rôle |
|---|---|
| `lister_recettes` | résumés (id, nom, application, produit, statut, nb de vidéos) |
| `lire_recette` | recette complète |
| `creer_recette` | crée à partir d'éléments + réglages + métadonnées ; valide via `services/recettes.py` |
| `modifier_recette` | remplace des champs d'une recette existante (version +1) |
| `verifier_recette` | contrôle dans le plateau configuré, tensions 0–10 V, vitesse ≤ 100 mm/s, durée estimée ; ne touche à rien |
| `ajouter_video` | ajoute `{url, visibilite, note}` |
| `chercher_recettes_proches` | recherche ci-dessus, à partir d'une description anonymisée de la demande |
| `decrire_format_recette` | renvoie le schéma des éléments (aide à Claude pour générer sans deviner) |

Aucun outil ne lance, n'arme, ne connecte ni ne déplace quoi que ce soit.

## Génération d'une expérience
- Les formes et profils vivent aujourd'hui **côté JavaScript** (`front/js/pages/atelier/formes.js`, `profils.js`, `texte.js`) ; le serveur Python ne fait que valider et stocker les éléments.
- Le profil de débit **sinus existe déjà** : `profil: {type:"sinus", min_v, max_v, periode_mm}`. « Débit sinusoïdal » = émettre ce profil, rien à inventer.
- Pour les trajectoires, le MCP émet des éléments `cordon` avec `chemin` (polyligne en mm, repère plateau) et `forme`/`params` lorsqu'ils existent (cercle, spirale, sinusoïde, courbe) pour que l'élément reste éditable dans l'Atelier. v1 : ligne, rectangle, cercle, sinusoïde, spirale, polyligne libre, points. Une petite bibliothèque Python de générateurs de chemins est nécessaire (la géométrie de `formes.js` est simple, ~100 lignes).
- **Texte** (« écris mon prénom ») : la police à un trait est en JS. v1 : Claude peut fournir lui-même des polylignes (qualité variable) ; un **port Python de la police** est une étape ultérieure si l'usage le justifie. Choix du constructeur : port dès la v1 seulement s'il tient en peu de lignes.

## Livraison en deux PR (mon choix)
1. **PR A — backend + MCP** : champs de données, service d'index/recherche, serveur MCP, tests, `requirements-mcp.txt`, doc d'installation (config Claude Desktop / `claude mcp add`).
2. **PR B — interface** : champs dans « Save to Recipes » (description, application, product, bead diameter, tags) pour que les commerciaux saisissent à la main ; liens vidéo sur les cartes de la page Recettes (libellés « Public video » / « Customer video »). Tout en anglais.

## Tests (TDD)
Service d'index (empreinte, resynchronisation, seuil, tri) avec faux embedder ; validation des nouveaux champs (URL http/https seulement, bornes) ; outils MCP appelés sans transport ; **test d'imports interdits** ; test que `creer_recette` produit un fichier relu par `services/recettes.py` et accepté par `valider_projet` côté simulation quand le plateau est calibré.

## Limites connues
- **Diamètre de cordon et tension de débit** : aucun lien modélisé. Claude choisit la tension à partir du matériau configuré (`materiau.tension_debit_V`) ou d'une recette proche déjà testée ; seul l'essai à blanc puis l'essai réel le confirment. Le diamètre est une métadonnée.
- La qualité de l'anonymisation dépend de celui qui rédige la description ; le MCP rappelle la règle dans la description de l'outil mais ne peut pas détecter un nom de client.
- Une recette modifiée perd son statut « testé en réel » (comportement existant).

## Laissé au constructeur
Nom du paquet (**pas `mcp/`** : conflit avec le SDK ; par ex. `serveur_mcp/`), seuil de similarité (à calibrer sur des exemples réels), taille exacte du modèle, format d'estimation de la durée (réutiliser celui de la liste), messages d'erreur du MCP (anglais).
