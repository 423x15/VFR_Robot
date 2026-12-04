# Banc de dosage ViscoTec : guide de tous les branchements

> Copie de `Banc de dosage ViscoTec guide de tous les branchements.md` (Alexis Lalanne, 2026-11-25) avec deux corrections faites par Claude : (1) la consigne de débit est sur **AO5** (le code et le banc l'utilisent ; le guide d'origine disait AO1) — confirmé au banc par la modulation du 2026-11-25 ([04](04-doseur.md)) ; (2) la liaison Ethernet du robot est **validée** (voir le tableau réseau). Le reste est inchangé.

Nov 25, 2026 · @Alexis Lalanne

## Vue d'ensemble

Le PC commande le relais et l'AO par un bus RS485, le plug'n'dose par des fils, et le robot par un câble Ethernet ; une seule alimentation 24 V avec un 0 V commun alimente le côté doseur.

&#91;embedded content: architecture du banc · PC, relais, AO, plug'n'dose, robot\]

Le relais envoie les ordres de dosage et de retrait et lit le défaut ; l'AO fixe le débit en 0-10 V ; l'arrêt d'urgence est en série entre le +24 V et les contacts du relais. La liaison DB37 optionnelle entre le robot et le relais n'est pas dessinée.

## Matériel et rôle de chacun

Neuf éléments composent le banc : le relais et l'AO partagent un bus RS485 avec le PC, le robot passe par l'Ethernet, et le plug'n'dose reçoit ses ordres par fils.

| Élément | Rôle | Liaison | Réglage |
| --- | --- | --- | --- |
| PC Windows (Python) | Chef d'orchestre : recettes, consigne de débit, sécurité, journal | USB-RS485 vers relais et AO ; Ethernet vers robot | Port COM « Modbus » ; IP fixe dans le réseau du robot |
| Adaptateur Waveshare USB TO RS485 | Pont entre le PC et le bus Modbus | Bornes A, B et GND | 9600 bauds, 8 bits, sans parité, 1 stop |
| Waveshare Modbus RTU Relay (D) | 8 sorties relais 10 A et 8 entrées 5-36 V | RS485 + 24 V | Adresse Modbus 1 |
| Waveshare Modbus RTU Analog Output 8CH (B) | 8 sorties analogiques 0-10 V | RS485 + 24 V | Adresse Modbus 2 (1 en sortie d'usine) |
| Alimentation 24 V 3 A | Alimente relais, AO et plug'n'dose | Fils +24 V et 0 V | Prise murale |
| Arrêt d'urgence | Coupe le +24 V des contacts du relais | En série entre le +24 V et les COM du relais | Contact normalement fermé |
| plug'n'dose (ancien modèle) + eco-PEN | Commande du moteur du doseur | 6 fils vers relais et AO | Voir la section dédiée |
| Robot Janome JR3303N-BC | Trajectoires de dosage | Ethernet vers le PC ; alimentation secteur propre | IP et port TCP à relever sur le robot |
| Potentiomètre + inverseur PC/Manuel (option démo) | Régler le débit à la main | Sur le fil vert de consigne | Position « Manuel » ou « PC » |

## Alimentation 24 V

Une seule alimentation 24 V 3 A alimente le relais, l'AO et le plug'n'dose ; le robot a sa propre alimentation secteur, et un 0 V commun sert de référence à tout le reste.

| Destination | +24 V | 0 V |
| --- | --- | --- |
| Relais (D) | Borne V+ | Borne V− (GND) |
| AO 8CH (B) | Borne 7-36 V | Borne GND (une seule, partagée avec le bus) |
| plug'n'dose | Fil jaune | Fil gris |
| Contacts du relais (CH1 et CH2) | +24 V via l'arrêt d'urgence vers COM1 et COM2 | Sans objet |
| Entrées du relais (DI) | Sans objet | COM des entrées relié au 0 V (signaux PNP) |

Le 0 V du 24 V est la masse commune : bornes GND du relais et de l'AO, borne AGND de l'AO, fil gris du plug'n'dose. Si la liaison DB37 avec le robot est câblée, on relie aussi ce 0 V à la masse des E/S du robot, jamais le +24 V.

L'arrêt d'urgence matériel coupe le +24 V des COM du relais : plus aucun ordre de dosage ou de retrait ne peut alors atteindre le plug'n'dose, quoi que fasse le logiciel.

## Liaison PC vers relais et AO (USB-RS485)

Le PC parle au relais et à l'AO sur un seul bus RS485 à deux fils (A et B), à 9600 bauds, 8 bits, sans parité, 1 stop ; chaque module a sa propre adresse Modbus.

| Adaptateur USB-RS485 | Relais (D) | AO 8CH (B) |
| --- | --- | --- |
| A | A | A |
| B | B | B |
| GND | GND | GND (c'est le 0 V du 24 V, déjà relié) |

Les deux modules sont branchés en parallèle sur les mêmes fils A et B. Si rien ne répond, inverser A et B sur l'adaptateur est le premier essai.

| Module | Adresse Modbus | Ce que le PC y écrit ou lit |
| --- | --- | --- |
| Relais (D) | 1 | Fermer ou ouvrir CH1 à CH8 ; fermer un relais pour une durée donnée (« flash ») ; lire les entrées DI1 à DI8 |
| AO 8CH (B) | 2 | Écrire la tension de chaque voie en millivolts, de 0 à 10000 (5000 = 5 V) |

Ne changez jamais l'adresse ou la vitesse d'un module sans raison : le PC perdrait la communication avec lui.

## Relais Waveshare (D) : sorties et entrées

Le relais ferme deux contacts pour ordonner le dosage (CH1) et le retrait (CH2), et lit le signal de défaut du plug'n'dose sur DI2.

| Borne | Branchée sur | Fonction |
| --- | --- | --- |
| V+ et V− | Alimentation 24 V | Alimentation du module |
| A et B | Bus RS485 | Communication avec le PC |
| COM1 | +24 V via l'arrêt d'urgence | Alimente le contact 1 |
| NO1 | plug'n'dose, fil blanc | CH1 : ordre de dosage |
| COM2 | +24 V via l'arrêt d'urgence | Alimente le contact 2 |
| NO2 | plug'n'dose, fil marron | CH2 : ordre de retrait |
| NO4 | Entrée du robot (DB37) | CH4 : « Dosage terminé », si la liaison DB37 est câblée |
| CH5 à CH8 | Libres | Lampe, colonne lumineuse, options |
| DI2 | plug'n'dose, fil rose | Lecture du défaut (clignote toutes les 0,5 s) |
| DI3 | Sortie du robot (DB37) | « En position, dose », si la liaison DB37 est câblée |
| COM des entrées | 0 V | Référence des entrées PNP |

Quand le PC ferme CH1, le contact envoie le +24 V sur le fil blanc : le doseur tourne. Quand il ouvre CH1, le doseur s'arrête. CH2 fonctionne de la même façon pour le retrait.

## Module AO 8CH : consigne de débit 0-10 V

La voie AO5 envoie une tension de 0 à 10 V sur le fil vert du plug'n'dose pour régler le débit, et AGND donne la référence 0 V sur le fil gris.

| Borne | Branchée sur | Fonction |
| --- | --- | --- |
| 7-36 V | Alimentation 24 V (+) | Alimentation du module |
| GND (unique) | 0 V du 24 V | Alimentation et référence du bus RS485 |
| A et B | Bus RS485 | Communication avec le PC |
| AO5 | plug'n'dose, fil vert | Consigne de débit, 0 à 10 V |
| AGND | plug'n'dose, fil gris | Référence de la consigne |
| AO1 à AO4, AO6 à AO8 | Libres | Extensions futures |

Le module a une seule borne GND, placée sous la borne d'alimentation : elle sert à la fois d'alimentation et de référence au bus.

Pour la démo manuelle, un potentiomètre avec une résistance en série et un inverseur PC/Manuel peut remplacer l'AO sur le fil vert : en position « Manuel », le potentiomètre règle le débit ; en position « PC », c'est l'AO5.

La correspondance entre tension et débit réel reste à étalonner avec une balance.

## plug'n'dose (ancien modèle) : couleur de chaque fil

Six fils relient le plug'n'dose à l'alimentation, au relais et à l'AO ; ce codage est celui de votre ancien modèle, déjà validé sur le banc (dosage et modulation du débit).

| Fil | Fonction | Branché sur |
| --- | --- | --- |
| Jaune | Alimentation +24 V | +24 V |
| Gris | 0 V | 0 V du 24 V et AGND de l'AO |
| Blanc | Entrée de dosage | NO1 du relais |
| Marron | Entrée de retrait | NO2 du relais |
| Rose | Sortie de défaut (24 V / 0 V qui alterne toutes les 0,5 s) | DI2 du relais |
| Vert | Entrée de consigne de débit, 0 à 10 V | AO5 de l'AO |

**Attention : le manuel joint (INST-019973/A) décrit le plug'n'dose 2.0, dont les couleurs sont différentes.** Ne mélangez pas les deux tableaux : le manuel 2.0 indique que ses fils « réservés » ne doivent pas être utilisés, sous peine d'endommager la commande (fiche système 1, §3.2, p. 10).

| Fonction | Ancien modèle (votre banc) | plug'n'dose 2.0 (manuel joint) |
| --- | --- | --- |
| +24 V | Jaune | Blanc/rouge |
| 0 V | Gris | Blanc/vert |
| Dosage | Blanc | Jaune |
| Retrait | Marron | Gris |
| Consigne 0-10 V | Vert | Noir |
| Défaut | Rose (sortie qui clignote) | Bleu (sortie, niveau haut = erreur) |
| Réinitialisation d'erreur | Non utilisée sur votre banc | Rouge |
| Réservés, ne pas utiliser | Les six fils sont tous utilisés | Blanc, violet, marron, vert |

Sur le 2.0, le jaune est l'entrée de dosage alors que sur l'ancien modèle c'est le +24 V : une erreur de lecture du tableau serait grave.

## Robot Janome : liaison Ethernet avec le PC

Le PC se relie au robot par un câble Ethernet direct vers le port LAN du robot ; le port RS232 COM1 n'est plus utilisé, et le robot garde son alimentation secteur et son pendant.

| Liaison | Raccordement | Réglage |
| --- | --- | --- |
| PC vers robot | Câble Ethernet RJ45, du PC au port LAN du robot | IP du PC fixée dans le même réseau que le robot ; éviter le réseau du Wi-Fi |
| Alimentation du robot | Prise secteur propre, sans lien avec le 24 V du banc | Aucun |
| Pendant (télécommande) | Prise dédiée du robot | Sert à relever les réglages réseau et à créer les programmes |
| Synchronisation DB37 (optionnelle) | Sortie du robot vers DI3 du relais ; CH4 du relais vers une entrée du robot | Brochage et type NPN/PNP à lire dans le manuel « External Control I (I/O-SYS) » |

**Réseau validé sur le robot réel (Ethernet, port TCP 10031) :**

| Élément | Valeur |
|---|---|
| IP du robot | 192.168.200.180 (masque 255.255.255.0), lue sur le pendant |
| IP du PC (fixe, invite administrateur Windows) | `netsh interface ip set address name="Ethernet" static 192.168.200.250 255.255.255.0` ; retour DHCP : `... dhcp` |
| Pendant, réglages obligatoires | MODE → **External Run Mode** ; MODE → Administration → Administration Settings Mode → **Start Channel = Ethernet** (sinon le robot ne répond à rien, pas même au ping) |
| Port TCP de contrôle | **10031** (jamais 10030, réservé au logiciel officiel Janome) |

La liaison DB37 sert à synchroniser les cordons au millisecème : le robot signale qu'il est en position, le relais lui répond que la dose est terminée. Elle n'est pas nécessaire pour que le PC lance des programmes par Ethernet.

## Sécurité et contrôle avant mise sous tension

Le logiciel n'est jamais la seule sécurité : l'arrêt d'urgence matériel coupe le +24 V des contacts du relais, et le code applique en plus les règles suivantes.

1. Au démarrage et à la sortie du programme, tous les relais sont ouverts et la consigne est à 0 V.
2. Dosage (CH1) et retrait (CH2) ne sont jamais fermés en même temps.
3. Le dosage passe toujours par un « flash » : la durée est gérée par le module, donc un plantage du PC ne laisse pas le doseur tourner.
4. Pause entre la fin du dosage et le retrait : 20 ms (eco-PEN XS 180), 30 ms (300, 330, 450), 70 ms (600, 700). Le retrait est toujours plus court que le dosage.
5. Le fil rose est lu sur DI2 toutes les 100 à 200 ms : plusieurs changements d'état en environ 1,5 s signalent un défaut, et tout s'arrête immédiatement.
6. Le câble du doseur se branche et se débranche uniquement hors tension, avec le câble d'origine, sans le rallonger (manuel plug'n'dose 2.0, §2.5).
7. Jamais de dosage à sec : le stator du doseur serait détruit (même manuel, §2.5).
8. Robot : zone dégagée et main sur son arrêt d'urgence avant tout mouvement ; le logiciel ne contourne jamais l'arrêt d'urgence du robot.

Contrôle à faire avant chaque mise sous tension :

- [ ] Polarité du 24 V vérifiée au multimètre avant de brancher les modules
- [ ] 0 V commun : relais, AO (GND et AGND), fil gris du plug'n'dose
- [ ] COM1 et COM2 reçoivent le +24 V par l'arrêt d'urgence
- [ ] Fil blanc sur NO1 et fil marron sur NO2, sans inversion
- [ ] Fil rose sur DI2 et fil vert sur AO5
- [ ] A et B reliés sur les deux modules, adresses 1 et 2
- [ ] Doseur rempli de fluide
- [ ] Robot : zone dégagée, arrêt d'urgence accessible

## Dépannage par symptôme

Quand quelque chose ne répond pas, partez du symptôme : la plupart des pannes viennent d'une alimentation, d'un fil A/B inversé ou d'un port COM mal choisi.

| Symptôme | Cause probable | Vérification |
| --- | --- | --- |
| Windows ne montre aucun port COM pour l'adaptateur RS485 | Câble, port USB ou pilote | Gestionnaire de périphériques, dossier « Ports (COM et LPT) » ; essayer un autre port USB |
| Le relais ne répond pas | Pas de 24 V, A et B inversés, mauvais port COM, mauvaise adresse | Alimentation du module, inverser A et B, tester avec la console du relais |
| Le relais commute mais le doseur ne tourne pas | Pas de +24 V sur COM1 ou COM2 (arrêt d'urgence ouvert), fil blanc pas sur NO1 | Multimètre entre COM1 et le 0 V |
| Pas de tension sur AO5 | Module non joignable à l'adresse 2, valeur hors 0-10000 mV, AGND non relié | Écrire 5000 mV et mesurer entre AO5 et AGND |
| Le débit ne change pas | Fil vert pas sur AO5, inverseur en position « Manuel » | Position de l'inverseur PC/Manuel, fil vert |
| Défaut permanent sur DI2 | Le plug'n'dose signale une erreur | Arrêter le dosage, vérifier le fluide et le câble du moteur |
| Le robot ne répond pas | IP du robot inconnue, PC pas dans le même réseau, câble, port TCP inconnu | Câble branché sur le port LAN, voyants du RJ45, `ping` sur l'IP du robot |
