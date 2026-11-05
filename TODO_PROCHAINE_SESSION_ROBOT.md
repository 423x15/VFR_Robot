# TODO — prochaine session avec le robot + le doseur

Objectif : lever les inconnues actuelles (mouvement robot, synchro robot↔doseur,
calibration doseur) pour qu'on puisse ensuite coder le séquenceur de cordons
**sans avoir le matériel sous la main**. Tout ce qui est noté ici doit finir
dans `CLAUDE.md` une fois vérifié, exactement comme pour R0.

Sécurité à chaque étape « armer » : Alexis présent, zone robot dégagée, main
sur l'arrêt d'urgence. On ne contourne jamais ça.

## Avant de commencer
- PC en IP statique `192.168.200.250/24`, robot `192.168.200.180` (voir CLAUDE.md).
- Pendant : `MODE` → **External Run Mode**, puis Administration → **Start Channel = Ethernet**.
- `python robot_console.py --ip 192.168.200.180 --debug` (le `--debug` est important :
  on veut voir chaque trame envoyée/reçue pour pouvoir les documenter après coup).

## A. Robot — commandes de mouvement (bloquant pour les cordons)

Rien de tout ça n'a encore tourné sur le vrai robot — seul R0 l'a. À faire dans
cet ordre, en notant pour **chaque** commande : trame envoyée, trame reçue,
code retour (0000 / FFFF / e_), et ce qui s'est physiquement passé.

1. **R1 (changer de programme)** — d'abord demander à Alexis/au pendant quels
   programmes existent déjà et leurs numéros. Tester `programme N` sur un numéro
   réel. Noter le statut avant/après (`statut`).
2. **R2 (retour home)** — tester, noter la position atteinte (`position` avant
   et après). C'est quoi le point « home » exact du JR3303N-BC ?
3. **R3 (démarrer)** — **seulement sur un programme de test vide/sûr** enregistré
   au pendant par Alexis au préalable (pas de dosage, pas de pointe, juste un
   petit aller-retour entre deux points dégagés). Noter : réponse finale, durée,
   est-ce que ça attend une condition d'entrée avant de démarrer ?
4. **R4 (arrêt temporaire)** — l'envoyer pendant que R3 est en cours d'exécution
   (programme de test toujours). Vérifier que ça arrête bien, noter le code
   d'état obtenu après (`statut`).
5. **M1 (point à point)** — tester avec un déplacement **petit et sûr** (quelques
   mm, zone où rien ne peut être touché) :
   - noter `position()` avant ;
   - envoyer un `aller X Y Z` avec un delta connu sur un seul axe à la fois ;
   - comparer la position obtenue avec celle demandée.
   Ça valide (ou invalide) l'encodage actuellement **deviné** dans le code
   (0,0005 mm/compte, ordre des champs, flag « Righty », champs MT1/MT2 à
   zéro). Si ça échoue (`e2`, `FFFF`, mouvement incohérent avec la demande),
   garder la trame brute exacte (`--debug`) pour qu'on puisse la comparer au
   manuel ensuite — **ne pas réessayer en changeant des valeurs au hasard**.
6. **M2 / M3 (ligne / arc continus)** — nécessaires pour un vrai cordon (M1 ne
   fait que des points isolés). Leur format est **totalement inconnu** dans ce
   projet. Si on a accès entre-temps au manuel JR3000N « External Control II
   (COM) » (annexe A : format de position 24 car., annexes B/C), c'est le
   moment de le lire et de documenter M2/M3 dans CLAUDE.md avant de les tester.
   Sans ce manuel, ne pas inventer le format.

## B. Robot — E/S DB37 (synchro robot ↔ doseur)

But : savoir quelle broche du DB37 fait quoi, pour câbler proprement la
synchro (robot « en position / prêt » → doseur, doseur « dosage terminé » → robot).

1. Lire `es 0` (sysIn) et `es 3` (sysOut) en boucle pendant qu'un programme de
   test tourne sur le robot (R3) ou pendant qu'on actionne le pendant à la
   main, pour voir quels bits changent et à quel moment — ça permet de
   corréler bit ↔ fonction même sans le brochage exact du manuel.
2. Confirmer/obtenir le brochage DB37 réel (I/O-SYS) du JR3303N-BC : quelles
   broches = sorties robot (« Ready for Start », « Robot Stopping », « en
   position »…), lesquelles = entrées robot (départ externe, « dosage
   terminé »…).
3. Câbler : sortie robot « en position/prêt » → `DI3` du Relay (D) ; sortie du
   Relay (`CH4`) → entrée robot « dosage terminé ». Vérifier avec
   `relay_console.py` que ça bouge bien dans les deux sens.

## C. Doseur — calibration qui manque encore

Le doseur fonctionne (dosage/retrait/débit confirmés), mais il manque les
chiffres pour piloter un cordon précisément :

1. Mesurer le **temps de latence réel** entre `doser S` (commande envoyée) et
   l'écoulement effectif visible — nécessaire pour synchroniser avec le
   mouvement du robot.
2. Mesurer le **débit réel** (balance) pour plusieurs tensions AO (ex. 1, 2, 4,
   6, 8, 10 V) → table de calibration tension → débit.
3. Faire un essai manuel complet « dosage pendant que je déplace le robot à la
   main au pendant » pour avoir une référence qualitative (vitesse de
   déplacement raisonnable pour un cordon, à quoi ça ressemble) avant
   d'automatiser quoi que ce soit.

## À la fin de la session

Mettre à jour `CLAUDE.md` (section Ethernet + tableau des commandes + section
doseur) avec tout ce qui a été confirmé ou infirmé ici — trames exactes,
valeurs mesurées, brochage DB37. Une fois ces inconnues levées, le séquenceur
de cordons (classe `Doseur`, programme + synchro DB37) peut être écrit et
testé en `--sim` sans le matériel.
