# 04 — Doseur preeflow eco-PEN (plug'n'dose / EC200 2.0) et modules Waveshare

← [Index](README.md) · précédent : [03 Comportements](03-janome-comportements.md) · suite : [05 Tracé d'un cordon](05-trace-cordon.md)

> **Mise à jour 2026-11-30** : le contrôleur utilisé est désormais l'**EC200 2.0** (l'interface l'affiche ainsi). Ce document décrit le câblage et les règles de l'**ancien plug'n'dose** ; les couleurs de fils du 2.0 sont différentes et sa sortie de défaut est un **niveau**, pas un clignotement : la détection de défaut de la webapp (`services/defaut.py`) doit être **revérifiée** pour ce contrôleur (voir [10](10-points-ouverts.md)).

## Matériel ✅
| Élément | Liaison | Adresse |
|---|---|---|
| Waveshare **Modbus RTU Relay (D)** : 8 relais 10 A + 8 entrées 5-36 V | RS485 | Modbus **1** |
| Waveshare **Modbus RTU Analog Output 8CH (B)** : 8 × 0-10 V, 12 bits | même bus | Modbus **2** (sortie d'usine à 1) |
| Adaptateur USB → RS485 | port **COM5** (puce « USB-Enhanced-SERIAL CH343 ») | 9600 8N1 |
| plug'n'dose (ancien modèle) + eco-PEN | fils vers relais et AO | alim 24 V 3 A |

Sur ce PC, COM3 et COM4 sont des ports internes (identifiant USB Intel 8087:0ACA), **pas** le RS485. Le numéro de port peut changer si on change de prise
USB : la page de démarrage liste les ports ; en cas de doute, débrancher/rebrancher l'adaptateur et voir quel port disparaît.

## Câblage des E/S
| E/S | Fonction |
|---|---|
| Relais CH1 (NO1) | plug'n'dose **blanc** : démarrage dosage |
| Relais CH2 (NO2) | plug'n'dose **marron** : retrait anti-goutte |
| Relais CH4 | (cible) entrée robot DB37 « dosage terminé » — pas câblé |
| Entrée DI2 | plug'n'dose **rose** : défaut (**clignote**, voir règle 6) |
| Entrée DI3 | (cible) sortie robot DB37 — pas câblé |
| **AO5** | plug'n'dose **vert** : consigne de débit 0-10 V ✅ (`AO_DEBIT = 5`, c'est cette voie qui fait tourner le doseur ; un passage à AO1 le 2026-11-18 était une erreur, annulé) |
| AGND | plug'n'dose **gris** |

## Modbus — Relay (D)
| Adresse | Contenu | FC |
|---|---|---|
| 0x0000-0x0007 | relais CH1-CH8 (0xFF00 ON, 0x0000 OFF, 0x5500 bascule) | 01, 05 |
| 0x00FF | tous les relais | 05 |
| 0x0200+ch | **flash ON** : ferme puis rouvre seul après (valeur × 100 ms) | 05 |
| 0x0400+ch | flash OFF | 05 |
| 0x0000-0x0007 (FC02) | entrées DI1-DI8 | 02 |
| 0x1000+ch | mode du canal | 03/06 |
Trames de référence : `01 05 00 00 FF 00 8C 3A` (CH1 ON), `01 01 00 00 00 08 3D CC` (lecture relais).
Pilote : `RelayD.allumer/eteindre/flash_on/relais()/entrees()/tout_eteindre()`.

## Modbus — AO 8CH (B)
Écriture d'une voie en FC06 à `0x0000 + (voie − 1)`, valeur en **mV** (0-10000) ; lecture FC03 des 8 voies. Pilote : `AoB.ecrire(voie, volts)`, `lire_tout()`, `tout_a_zero()`.
Nous n'utilisons **que** AO5 (voie du débit). Ne jamais modifier l'adresse Modbus ni la vitesse d'un module sans demande explicite.

## Règles de sécurité (non négociables, dans le code)
1. Au démarrage et à la sortie (même exception/Ctrl+C) : relais ouverts, consigne à 0 V.
2. Dosage (CH1) et retrait (CH2) jamais fermés ensemble (verrouillage dans le pilote).
3. **Dosage toujours en flash court** : le module rouvre le relais seul, un plantage du PC ne laisse jamais tourner le doseur.
4. Pause minimale entre fin de dosage et retrait : 20 ms (XS 180), 30 ms (300/330/450), 70 ms (600/700).
5. Retrait toujours **plus court** que le dosage (marche à sec = stator détruit). Éviter de faire tourner la pompe à vide.
6. Défaut clignotant (DI2) : plusieurs changements d'état en ~1,5 s ⇒ arrêt immédiat de tout. (Lecture 100-200 ms ; implémentée dans la webapp, en simulation seulement : voir plus bas.)
7. L'arrêt d'urgence matériel coupe le +24 V des COM des relais : le logiciel n'est jamais la seule sécurité.

## Flash et arrêt du dosage ✅ (leçon du 2026-11-18)
- Flashs de **5 s renouvelés toutes les 4 s** : le doseur continuait à tourner jusqu'à ~5 s dans le vide à l'arrivée (l'ouverture du relais n'annule pas
  forcément un flash en cours — non vérifié directement).
- Maintenant (`services/trajectoire.py`) : flash **0,6 s** (`DUREE_FLASH_S`) renouvelé toutes les **0,25 s** (`RENOUVELLEMENT_FLASH_S`), premier flash
  **immédiat** (avant, le premier flash n'arrivait que 4 s après le départ → cordon décalé de 120 mm à 30 mm/s).
- À la fin : `_arreter_dosage()` ouvre le relais, **relit** l'état, 3 essais ; déclenché à l'arrivée **estimée** du robot (réglage
  `decalage_arret_dosage_s`) et en filet de sécurité à la fin/erreur/arrêt. Résultat constaté : « beaucoup mieux ».
- `pre_dosage_s` (0,2 s) : le dosage démarre avant le départ du robot pour compenser la latence du doseur.

## Débit
`ServiceDoseur.regler_debit(volts)` écrit AO5. Cordon à débit constant : tension du matériau (`materiau.tension_debit_V`, appliquée avant le premier flash).
Cordon à débit variable ✅ (validé au banc) : liste de tensions par point (éditeur de nœuds, rampe, sinus du canvas) interpolée par abscisse curviligne
(`interpoler_tensions`) sur le chemin ré-échantillonné, puis appliquée **pendant le mouvement** : à chaque tick de position estimée (~10 Hz) on cherche le point
le plus proche (vers l'avant) et on écrit sa tension sur AO5 si elle change de ≥ 0,02 V. *(Bug corrigé le 2026-11-18 : la tension n'était appliquée qu'à la fin
d'un tronçon M7, donc tout d'un coup après le cordon → débit resté constant.)* La latence débit ↔ tension n'est pas compensée (voir [10](10-points-ouverts.md)).
Étalonnage débit/tension/latence : **pas fait**.

## Suck-back natif du contrôleur (précisé par l'utilisateur, 2026-11-25) et tests du Relay en direct
- Le **contrôleur plug'n'dose fait lui-même le suck-back** (retrait) **à chaque fin de dosage, pendant ≈ 250 ms**. Il ne faut donc **pas relancer un dosage pendant ce temps** :
  respecter un délai ≥ 250 ms (marge à valider) après la fin d'un flash CH1 avant le suivant. Cela vaut aussi pour les flashs courts enchaînés du cordon synchronisé.
  Le retrait par CH2 n'est plus nécessaire pour l'anti-goutte (à confirmer avec le manuel).
- Test au banc du 2026-11-25 (stator non installé) : le Relay (D) sur **COM5** (adaptateur CH343), adresse 1, flashs CH1 de 0,3 / 0,5 / 1 s, cycle dosage → pause 70 ms →
  retrait CH2 : relais conformes, DI à 0 (pas de défaut). Le module AO 8CH n'était **pas** sur le bus ce jour-là (adresses 2 à 10 muettes).
- Constat de ce jour-là : le pilote `RelayD` n'avait pas de verrouillage CH1/CH2 ; il a été ajouté ensuite (voir « Verrouillage dosage / retrait » plus bas).

## Modulation 0-10 V sur AO5 avec le contrôleur branché directement ✅ (2026-11-25)
- Il faut **mettre le contrôleur en mode « Analog input Voltage »** : au premier essai ce mode n'était pas activé, la consigne n'avait aucun effet ; au second, activé, la modulation fonctionne.
- Test : dosage CH1 de 3 s (flash), AO5 à 2 V puis 5 V puis 8 V (1 s par palier), valeurs relues exactes, vitesse du moteur modulée (constaté par l'utilisateur), DI2 à 0, relais rouvert seul, tout à zéro à la fin.
- Module AO 8CH : adresse 2, V2.10, sur le même bus RS485 que le Relay (COM5). Si l'AO ne répond pas : vérifier son **alimentation 24 V** (c'était la cause le 2026-11-25).
- Stator non installé pour ces essais ; étalonnage tension/débit toujours à faire.

## Règle en dur : pas de dosage pendant le suck-back (2026-11-25)
- **Où** : `webapp/services/doseur.py` (`ServiceDoseur.doser / couper_dosage / arret_urgence / verifier_pret_a_doser / attendre_suckback`, exception `SuckbackEnCours`). Tous les appelants passent par là : tracé (`executer_cordon`), pilotage manuel (WebSocket), routes `/doseur/doser` et `/doseur/cycle` (réponse **409** + message).
- **Règle** : après la fin d'un dosage (flash expiré, `couper_dosage`, `arret_urgence`), aucun nouveau dosage avant **150 ms + t_R**. Renouveler un flash encore actif n'est pas un nouveau dosage. Pilotage manuel : refus avec message (la consigne de débit n'est pas touchée). Tracé : `attendre_suckback()` (plafond 5 s) avant le premier flash.
- **t_R** : réglage du contrôleur, `t_R [ms] = quantité de retour / vitesse de retour x 60000` (écran du contrôleur : PROGRAMMES → Éditer programme → SUCK-BACK : Délai, Quantité, Vitesse). Dans `config.json` : `suckback_t_r_s` (défaut **0,25 s**, valeur indiquée par l'utilisateur ; à remplacer par la valeur calculée depuis les réglages réels).
- **Source et limites** : manuel **eco-CONTROL EC200 2.0** §4.9.3 p. 30 et §8.3.2 p. 100, via NotebookLM. **Aucun document de l'ancien plug'n'dose** n'a été fourni : l'application de cette règle à l'ancien modèle n'est pas confirmée (on la garde par prudence). Le 2.0 signale un défaut si on relance pendant le suck-back (ex. erreur 39).
- Non trouvé dans les documents : valeurs de t_R par taille d'eco-PEN, cadence maximale, fonction du fil marron de l'ancien modèle, signification du clignotement à 0,5 s de DI2. Largeur minimale du signal de démarrage externe du 2.0 : > 20 ms (> 90 ms si la sortie de confirmation n'est pas lue) — **non appliquée dans le code**.

## Détection du défaut du plug'n'dose (DI2) — implémentée (2026-11-25, simulation seulement)
- **Où** : `webapp/services/defaut.py` (`DetecteurClignotement`, `SurveillanceDefaut`), branchée dans `ServiceDoseur.demarrer_surveillance` (appelée à `POST /doseur/connecter`).
- **Règle** : DI2 (fil rose) lue toutes les **150 ms** ; **2 changements d'état ou plus en 1,5 s** = défaut (un clignotement à 0,5 s en donne 3). Un seul changement ne déclenche rien. Une lecture Modbus en échec est ignorée.
- **À la détection** : `arret_urgence()` du doseur (relais ouverts, AO à 0 V), arrêt du tracé et du robot (`/api/stop` : R4, M6), message dans le pilotage manuel. Le défaut est **verrouillé** : `DefautDoseur` à toute demande de dosage (manuel, routes, tracé) tant qu'il n'est pas acquitté.
- **Acquittement** : `POST /doseur/acquitter` (bouton dans Pilotage manuel), **refusé (409)** tant que DI2 clignote encore. `GET /doseur/etat` expose `defaut` et `defaut_detail`.
- **Limites** : valable pour l'**ancien** plug'n'dose (sortie qui clignote). Le contrôleur EC200 2.0 signale un défaut par un niveau, pas un clignotement. Un niveau fixe de DI2 n'est PAS traité comme un défaut. **Jamais essayé sur le matériel réel** : provoquer un défaut au banc (ex. dosage à sec stator retiré, selon le manuel) et vérifier la détection, l'arrêt du robot et l'acquittement.
- **Correction** : le test « Défaut plug'n'dose » de la page Configuration lisait 0,75 s seulement (6 lectures) et n'aurait jamais vu un clignotement à 0,5 s ; il lit maintenant 1,5 s.

## Verrouillage dosage / retrait (CH1 / CH2) — implémenté (2026-11-25, simulation seulement)
- **Pilote** : `RelayD(bus, adresse, exclusifs=((1, 2),))` (`banc-dosage/banc/relay_d.py`) lit l'**état réel** des relais avant toute fermeture (`allumer`, `basculer`, `flash_on`) et lève `InterlockRelais` si la voie exclusive est fermée ; `tout_allumer` et `flash_off` sur une voie verrouillée sont refusés ; ouvrir est toujours permis. Sans `exclusifs` le pilote reste générique (les consoles `relay_console.py` / `dosage_console.py` n'ont **pas** le verrou).
- **Service** : `ServiceDoseur` crée le relais avec le verrou CH1/CH2. `retraire()` attend en plus la **pause minimale de 70 ms** après la fin d'un dosage (`PAUSE_MIN_RETRAIT_S`, plus grande valeur des tailles eco-PEN car la taille n'est pas connue). Routes `/doseur/retraire` et `/doseur/cycle` : **409** sur verrou ; pilotage manuel : message d'erreur.
- **Pas fait** : « retrait toujours plus court que le dosage » (règle n°5) n'est contrôlé que par `/doseur/cycle`. Les flashs du module ont une résolution de 100 ms (un retrait de 70 ms devient 100 ms).
