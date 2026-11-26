# À tester au banc (liste unique)

Tout ce qui est livré **en simulation seulement** et qu'il faudra dérouler avec le robot réel (robot dégagé, main sur l'arrêt d'urgence, commencer lentement). Cocher au fur et à mesure et noter les écarts dans `docs/03-janome-comportements.md`. Mis à jour à chaque plan.

## Plan 4 — exécution multi-éléments (Lancer / Essai à blanc de l'Atelier)
- [ ] **Essai à blanc d'abord** (aucun dosage) : 2 cordons + 2 points, vitesse basse (10–30 mm/s) : l'ordre est respecté, la pointe monte au Z de déplacement entre éléments, aucun frottement.
- [ ] **Z de déplacement** : valeur réelle (`z_deplacement_mm`) assez haute pour dégager la matière/la pièce, assez proche pour ne pas perdre de temps ; vérifier que Z+ descend bien (déplacement < dépôt).
- [ ] **Montée/descente en M2 pur Z** (`_deplacer_doucement`) : pas de diagonale, pas de rebond à l'arrivée en Z.
- [ ] **Point de dosage** : placer → descendre → doser `duree_s` → retrait → remonter ; volume réel d'un point selon `duree_s` et le débit ; goutte au retrait ; délai suck-back respecté entre deux points rapprochés (pas de défaut DI2).
- [ ] **Enchaînement cordon → point → cordon** : dosage bien coupé avant de remonter, pas de fil, retrait fait à chaque fin d'élément.
- [ ] **Profil de débit le long du cordon** (rampe, sinus, perso) : le débit change **au bon endroit** du virage (nœuds du graphique ↔ position réelle) ; le décalage vient de la position **estimée** (voir `docs/05`) : mesurer l'écart en mm et le noter.
- [ ] **Arrêt (ARRÊT / Échap) en plein milieu** d'un élément et entre deux éléments : doseur coupé tout de suite, R4 (réponse tardive ~6 s), plus aucun mouvement ; « ↩ 0/0/0 » ramène le robot.
- [ ] **Refus** : Z de déplacement ≥ Z de dépôt, élément hors plateau, robot non armé : message clair, **rien ne bouge**.
- [ ] **Retour final** : un seul retour en 0/0/0 à la fin (Z d'abord), pas entre les éléments.
- [ ] **Durée estimée** de la barre du bas (hors déplacements à vide) comparée à la durée réelle : noter le rapport pour calibrer une vitesse à vide.

- [ ] **Premier lancement après démarrage du serveur** : la progression et le message « Terminé » arrivent bien (correctif SSE, vu en simulation seulement).
- [ ] **ARRÊT puis nouveau Lancer tout de suite** : `/api/stop` rend la main avant que le fil d'exécution ait fini ; vérifier qu'un Lancer immédiat ne chevauche pas l'arrêt (R4 répond en ~6 s).
- [ ] **Plateau calibré obligatoire** : sans calibration, Lancer est refusé avec un message clair.
- [ ] **Débit de repos** après un point et après le dernier cordon (`tension_debit_V`) : bonne valeur sur AO5.

- [ ] **ARRÊT en plein cordon** : le doseur **ne se rouvre pas** (CH1) pendant les ~6 s où le robot met à répondre à R4 (corrigé après la revue ; observer le relais) ; même chose pour le débit AO5.
- [ ] **ARRÊT pendant la montée / l'approche d'un point** : aucun mouvement XY ni descente ne part après l'arrêt (le robot s'arrête là où il est).
- [ ] **Robot en pause après ARRÊT** : Lancer est refusé (« le ramener au départ ») ; après « Ramener au départ » (Banc, Mise en route) il repart. Vérifier aussi ce que fait réellement un M2 reçu en pause (non observé).
- [ ] **Exclusion** : pendant une exécution, le JOG / pas à pas / retour à l'origine de l'écran Manuel (autre onglet, iPad) sont refusés ; Lancer est refusé pendant un retour au départ.
- [ ] **Après ARRÊT, verrou ~8 s** : le bouton Lancer redevient actif seulement quand le robot a fini de s'arrêter (`cordon_actif`).
- [ ] **Durée d'un point** : 0,1 s minimum ; le volume d'un point très court est reproductible (le relais travaille au dixième de seconde).

## Avant (livrés en simulation, jamais vus avec le robot réel)
- [ ] Nouveau front : écrans Banc, Manuel, Atelier sur le vrai robot (plan 1, 2, 3).
- [ ] Pavé tactile et stylet sur iPad (`setPointerCapture`, rejet de la paume, cibles 44 px), pincement au doigt.
- [ ] Suck-back, défaut DI2 clignotant, verrouillage CH1/CH2 (voir `docs/04-doseur.md`), étalonnage débit/balance.
