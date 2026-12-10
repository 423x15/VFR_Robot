"""Service robot — wrapper JanomeEthernet pour la webapp.

Le robot n'accepte qu'UNE SEULE connexion TCP : ce service en est l'unique propriétaire.

Faits confirmés sur le robot réel (voir CLAUDE.md racine) :
- R3 bloque jusqu'à la fin du programme (réponse finale) : il tourne donc dans un thread.
- R4 (arrêt temporaire) marche pendant un mouvement ; après R4 le robot repart à son
  point initial (pas de reprise de trajectoire) : « arrêter » = annuler le cycle.
- R1 (choix du programme) est intermittent : on vérifie toujours le résultat avec B1.
- Pendant une action, la liaison est occupée : statut()/position() renvoient alors les
  dernières valeurs lues (clé "perime": True) au lieu de bloquer.

En mode sim=True : FauxJanomeEthernet, robot armé d'office.
En mode matériel : JanomeEthernet(ip=...), l'opérateur arme explicitement (armer()).
Mouvements par coordonnées : M1 (approche), M2 (lignes) et M3 (arcs) validés en petit sur le robot réel.
"""
from __future__ import annotations

import math
import sys
import threading
import time
from pathlib import Path
from typing import Callable

sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from banc.janome import JanomeError  # noqa: E402

ETAT_STANDBY = "00000008"
ETAT_ARRET_TEMPORAIRE = "00000028"
POSITION_INITIALE = (0.0, 0.0, 0.0)   # X, Y, Z mm : position après R0, pièce dégagée
ANGLE_COIN_M7_MAX_DEG = 110.0   # au-delà, le chemin continu M7 est coupé (arrêt bref au coin) ; les angles droits restent enchaînés
DOSSIER_LOGS = Path(__file__).parent.parent / "logs"      # tracés M7 refusés par le robot (voir _sauver_m7_refuse)
def _z_en(z_mm, i: int) -> float:
    """Z du point d'indice i : `z_mm` est un nombre (Z constant) ou une liste (un Z par point du chemin)."""
    return z_mm[i] if isinstance(z_mm, (list, tuple)) else z_mm


VITESSE_MAX_MM_S = 100.0  # limite logicielle de prudence (validé seulement à 10 mm/s)
# Suivi du pointeur (Manuel) : petits M2 successifs, vitesse plafonnée, Z constant
VITESSE_SUIVI_MAX_MM_S = 40.0
PAS_SUIVI_MAX_MM = 12.0       # longueur maximale d'un M2 : le robot s'arrête au plus 12 mm après le dernier ordre
SEUIL_SUIVI_MM = 0.5          # en dessous, on considère que le robot est arrivé


class ServiceRobot:
    def __init__(self, ip: str | None = None, sim: bool = False):
        self.simule = bool(sim)
        from banc.janome_ethernet import JanomeEthernet

        if sim:
            from banc.simulation import FauxJanomeEthernet
            self._robot = JanomeEthernet(sock=FauxJanomeEthernet())
            self._robot.mouvements_autorises = True
        else:
            if ip is None:
                raise ValueError("ip required in hardware mode")
            self._robot = JanomeEthernet(ip=ip)

        self._verrou = threading.Lock()
        self._exec = self._exec_vide()
        self._jog_actif = False
        self._suivi_actif = False                 # suivi du pointeur en cours (écran Manuel) : voir suivi_demarrer
        self._suivi: dict = {}
        # renseigné par api/trajectoire : vrai pendant une exécution (les commandes manuelles sont alors refusées)
        self.trace_en_cours: Callable[[], bool] = lambda: False
        self._dernier_statut: dict = {}
        self._derniere_position: dict = {}

    # ------------------------------------------------------------------ armement
    @property
    def arme(self) -> bool:
        return bool(self._robot.mouvements_autorises)

    def armer(self) -> None:
        """Autorise les actions robot. À appeler explicitement par l'opérateur
        (robot dégagé, main sur l'arrêt d'urgence)."""
        self._robot.mouvements_autorises = True

    def desarmer(self) -> None:
        self._robot.mouvements_autorises = False

    # ------------------------------------------------------------------ lecture
    @property
    def jog_actif(self) -> bool:
        return self._jog_actif

    @property
    def manoeuvre_en_cours(self) -> bool:
        """Action de fond, mouvement bloquant, JOG ou suivi du pointeur : la liaison ne doit pas être remplacée."""
        return bool(self._exec["en_cours"] or self.occupe or self._jog_actif or self._suivi_actif)

    @property
    def occupe(self) -> bool:
        return bool(self._robot._action_en_cours)

    def position(self) -> dict:
        if self.occupe:
            return {**self._derniere_position, "perime": True}
        try:
            pos = self._robot.position()
            self._derniere_position = pos
            return pos
        except Exception as e:
            return {"erreur": str(e)}

    def statut(self) -> dict:
        if self.occupe:
            return {**self._dernier_statut, "perime": True}
        try:
            st = self._robot.statut()
            self._dernier_statut = st
            return st
        except Exception as e:
            return {"erreur": str(e)}

    def execution(self) -> dict:
        """État de l'action de fond (programme, init…) : en_cours, erreur, durée, etc."""
        with self._verrou:
            e = dict(self._exec)
        if e["en_cours"] and e["debut"] is not None:
            e["duree_s"] = round(time.time() - e["debut"], 1)
        return e

    # ------------------------------------------------------------------ actions de fond
    @staticmethod
    def _exec_vide() -> dict:
        return {"en_cours": False, "action": None, "programme": None,
                "interrompu": False, "erreur": None, "debut": None, "duree_s": None}

    def verifier_pret_a_tracer(self) -> None:
        """Avant une exécution d'éléments : robot armé, libre (aucune action de fond, aucun JOG, aucun autre tracé) et
        **en standby**. Après un ARRÊT (R4) le robot reste en pause : le premier M2 partirait d'un état jamais observé,
        il faut d'abord le ramener au départ (`PermissionError` = non armé, `RuntimeError` = pas prêt)."""
        self._exiger_pret()
        st = self._robot.statut()
        self._dernier_statut = st
        code = st.get("code_etat")
        if code != ETAT_STANDBY:
            indice = (" — send it back to the start first (Bench screen, Start-up)" if code == ETAT_ARRET_TEMPORAIRE else "")
            raise RuntimeError(f"robot not in standby: {st.get('etat_nom', code)}{indice}")

    def _exiger_pret(self) -> None:
        if not self.arme:
            raise PermissionError("robot not armed: arm it first (area clear, hand on the emergency stop)")
        if self.trace_en_cours():
            raise RuntimeError("a path is running: stop it first (STOP)")
        if self.occupe or self._exec["en_cours"]:
            raise RuntimeError("a robot action is already in progress")
        if self._jog_actif:
            raise RuntimeError("a manual move (JOG) is in progress")
        if self._suivi_actif:
            raise RuntimeError("pointer follow is in progress: release the red dot")

    def _lancer_fond(self, action: str, programme: int | None, fn: Callable[[], None]) -> None:
        with self._verrou:
            if self._exec["en_cours"]:
                raise RuntimeError("a robot action is already in progress")
            self._exec = {**self._exec_vide(), "en_cours": True, "action": action,
                          "programme": programme, "debut": time.time()}

        def cible() -> None:
            erreur = None
            try:
                fn()
            except Exception as exc:                      # noqa: BLE001
                erreur = str(exc)
            with self._verrou:
                self._exec["en_cours"] = False
                self._exec["erreur"] = erreur
                self._exec["interrompu"] = bool(self._robot.derniere_action_interrompue)
                self._exec["duree_s"] = round(time.time() - self._exec["debut"], 1)

        threading.Thread(target=cible, daemon=True, name=f"robot-{action}").start()

    def initialiser(self) -> None:
        """R0 : initialisation mécanique (le robot bouge vers ses butées). Non bloquant."""
        self._exiger_pret()
        self._lancer_fond("init", None, self._robot.servos_on)

    def selectionner_programme(self, numero: int, attente_s: float = 4.0) -> None:
        """R1 + vérification par B1 (R1 répond de façon intermittente sur le robot réel)."""
        try:
            self._robot.changer_programme(numero)
            return
        except JanomeError as exc:
            erreur = exc
        fin = time.time() + attente_s
        while time.time() < fin:
            st = self._robot.statut()
            if st.get("programme") == numero:
                return
            time.sleep(0.3)
        raise JanomeError(f"program {numero} not selected (R1: {erreur})")

    def lancer_programme(self, numero: int) -> None:
        """Sélectionne le programme puis le démarre (R3) dans un thread. Non bloquant.

        Refuse si le robot n'est pas armé, déjà occupé, ou pas en standby.
        Le suivi se fait avec execution() ; l'arrêt avec arreter()."""
        self._exiger_pret()
        st = self._robot.statut()
        self._dernier_statut = st
        self._derniere_position = self._robot.position()   # valeurs affichées pendant l'action
        if st.get("code_etat") != ETAT_STANDBY:
            indice = (" — use POST /robot/annuler to send it back to the start"
                      if st.get("code_etat") == ETAT_ARRET_TEMPORAIRE else "")
            raise RuntimeError(f"robot not in standby: {st.get('etat_nom', st.get('code_etat'))}{indice}")

        def sequence() -> None:
            self.selectionner_programme(numero)
            self._robot.demarrer()

        self._lancer_fond("programme", numero, sequence)

    def annuler_cycle(self) -> None:
        """Après un arrêt (R4), sort de la pause : R3 ramène le robot à son point de départ
        (constaté : pas de reprise de trajectoire). Le robot BOUGE. Non bloquant."""
        self._exiger_pret()
        st = self._robot.statut()
        self._dernier_statut = st
        self._derniere_position = self._robot.position()
        if st.get("code_etat") != ETAT_ARRET_TEMPORAIRE:
            raise RuntimeError(f"robot not in temporary stop: {st.get('etat_nom', st.get('code_etat'))}")
        self._lancer_fond("annulation", st.get("programme"), self._robot.demarrer)

    def retour_origine(self, vitesse_mm_s: float = 30.0) -> None:
        """Ramène le robot en POSITION_INITIALE (0/0/0), y compris après un arrêt (R4) :
        si le robot est en pause, R3 le fait d'abord sortir de la pause (il retourne à son point de
        départ, pas de reprise de trajectoire), puis déplacement lent Z d'abord, puis XY. Le robot BOUGE.
        Non bloquant."""
        self._exiger_pret()
        st = self._robot.statut()
        self._dernier_statut = st
        self._derniere_position = self._robot.position()
        code = st.get("code_etat")
        if code not in (ETAT_STANDBY, ETAT_ARRET_TEMPORAIRE):
            raise RuntimeError(f"robot neither in standby nor in temporary stop: {st.get('etat_nom', code)}")

        def sequence() -> None:
            if code == ETAT_ARRET_TEMPORAIRE:
                self._robot.demarrer()
            self.retour_position_initiale(vitesse_mm_s)

        self._lancer_fond("retour_origine", None, sequence)

    def aller_au_dessus(self, x: float, y: float, z: float, vitesse_mm_s: float) -> None:
        """Amène la pointe au-dessus du point (x, y) (repère robot), à la hauteur `z` (Z de déplacement) : Z d'abord, puis XY,
        lentement. Le robot BOUGE. Non bloquant (action de fond). Sert à vérifier visuellement un point avant d'y descendre."""
        self._exiger_pret()
        self._lancer_fond("aller_au_dessus", None, lambda: self._deplacer_doucement(x, y, z, vitesse_mm_s, z_en_dernier=False))

    def aller_par_le_haut(self, x: float, y: float, z: float, z_passage: float, vitesse_mm_s: float) -> None:
        """Amène la pointe à (x, y, z) sans jamais traverser bas : montée à `z_passage` (ou plus haut si elle y est déjà),
        trajet XY à cette hauteur, puis descente à la verticale jusqu'à `z`. Le robot BOUGE. Non bloquant. Sert à approcher
        un coin du plateau pour mesurer le zéro (la cible est à quelques mm du plateau)."""
        self._exiger_pret()

        def sequence() -> None:
            cur = self._robot.position()
            haut = min(float(z_passage), float(z), float(cur.get("z_mm", z_passage)))   # Z+ fait descendre : le plus petit = le plus haut
            self._deplacer_doucement(x, y, haut, vitesse_mm_s, z_en_dernier=False)
            self._deplacer_doucement(x, y, z, vitesse_mm_s, z_en_dernier=True)

        self._lancer_fond("aller_par_le_haut", None, sequence)

    def arreter(self) -> None:
        """R4 : arrêt temporaire. Toujours permis. Annule le cycle (le robot repart au départ)."""
        self._robot.arret_temporaire()

    # ------------------------------------------------------------------ déplacement manuel
    def jog_demarrer(self, axe: str, sens: int, niveau: int = 0) -> None:
        """M4 : démarre un JOG (il faut ensuite `jog_entretenir()` toutes les 100 ms). Exige l'armement."""
        self._exiger_pret()
        self._robot.jog_demarrer(axe, sens, niveau)
        self._jog_actif = True

    def jog_entretenir(self) -> None:
        self._robot.jog_entretenir()

    def jog_arreter(self) -> bool:
        """M6 : toujours permis."""
        try:
            return self._robot.jog_arreter()
        finally:
            self._jog_actif = False

    # ------------------------------------------------------------------ suivi du pointeur (Manuel)
    def suivi_demarrer(self) -> dict:
        """Début d'un suivi du pointeur : robot armé et libre. Le robot ne bouge qu'à Z CONSTANT (celui d'ici). Renvoie la
        position de départ. À chaque `suivi_pas`, un M2 court est envoyé vers la cible ; `suivi_arreter` y met fin."""
        self._exiger_pret()
        pos = self._robot.position()
        if not all(k in pos for k in ("x_mm", "y_mm", "z_mm")):
            raise RuntimeError("robot position unreadable: follow impossible")
        self._suivi = {"x": pos["x_mm"], "y": pos["y_mm"], "z": pos["z_mm"]}
        self._suivi_actif = True
        return dict(self._suivi)

    def suivi_pas(self, cible_x: float, cible_y: float, vitesse_mm_s: float, limites: dict,
                  pas_max_mm: float = PAS_SUIVI_MAX_MM, plancher=None) -> bool:
        """Un pas du suivi : M2 de la position suivie vers la cible (bornée à `limites`), de `pas_max_mm` au plus, à
        `min(vitesse, VITESSE_SUIVI_MAX_MM_S)`. Bloque jusqu'à l'arrivée. True si le robot a bougé."""
        if not self._suivi_actif:
            return False
        bx, hx = limites["x"]
        by, hy = limites["y"]
        cx, cy = min(max(float(cible_x), bx), hx), min(max(float(cible_y), by), hy)
        s = self._suivi
        dx, dy = cx - s["x"], cy - s["y"]
        d = math.hypot(dx, dy)
        if d < SEUIL_SUIVI_MM:
            return False
        if d > pas_max_mm:
            dx, dy = dx * pas_max_mm / d, dy * pas_max_mm / d
        nx, ny = s["x"] + dx, s["y"] + dy
        if plancher is not None and s["z"] > plancher(nx, ny) + 1e-6:      # plateau incliné : il remonte sous la pointe
            raise RuntimeError("follow stopped: the table is higher here, raise the tip first")
        self._robot.ligne_a(nx, ny, s["z"], min(max(vitesse_mm_s, 1.0), VITESSE_SUIVI_MAX_MM_S))
        if self._robot.derniere_action_interrompue:
            self._suivi_actif = False
            raise RuntimeError("follow interrupted (robot stopped): send the robot home (Go home)")
        s["x"], s["y"] = nx, ny
        self._derniere_position = {**self._derniere_position, "x_mm": nx, "y_mm": ny, "z_mm": s["z"]}
        return True

    def suivi_arreter(self) -> None:
        self._suivi_actif = False

    @property
    def suivi_actif(self) -> bool:
        return self._suivi_actif

    def deplacer_relatif(self, axe: str, delta_mm: float, vitesse_mm_s: float, limites: dict, plancher=None) -> None:
        """Pas à pas : déplace d'un axe de `delta_mm` (M2), cible bornée à `limites` {"x": (min, max), ...}.
        `plancher(x, y)` : Z maximum permis (zéro du plateau) ; un pas Z est raboté au plateau, un pas X/Y qui mettrait la pointe
        sous le plateau est refusé. Non bloquant. `ValueError` si, après bornage, il n'y a plus de déplacement."""
        self._exiger_pret()
        cle = axe.lower()
        if cle not in ("x", "y", "z"):
            raise ValueError(f"unknown axis: {axe!r}")
        pos = self._robot.position()
        courant = {"x": pos["x_mm"], "y": pos["y_mm"], "z": pos["z_mm"]}
        bas, haut = limites[cle]
        cible = min(max(courant[cle] + delta_mm, bas), haut)
        if plancher is not None and cle == "z" and delta_mm > 0:
            sol = plancher(courant["x"], courant["y"])
            if courant["z"] >= sol - 0.001:
                raise ValueError(f"Stopped at the table: the tip touches the measured table zero (Z {sol:.2f} mm). "
                                 "If the table has moved, delete the calibration (Bench › Calibration) and measure again.")
            cible = min(cible, sol)
        if abs(cible - courant[cle]) < 0.001:
            raise ValueError(f"already at the limit on {axe.upper()} ({courant[cle]} mm, limits {bas}-{haut})")
        courant[cle] = cible
        if plancher is not None and cle != "z" and courant["z"] > plancher(courant["x"], courant["y"]) + 1e-6:
            raise ValueError("Stopped at the table: the table is higher there, raise the tip first")
        self._lancer_fond("pas", None, lambda: self._robot.ligne_a(courant["x"], courant["y"], courant["z"], vitesse_mm_s))

    # ------------------------------------------------------------------ tracé de chemin
    def executer_chemin(
        self,
        points: list[tuple[float, float]],
        z_mm: float,
        vitesse_mm_s: float,
        callback: Callable[[int, float, float], None],
        stop_event: threading.Event,
        au_depart: Callable[[], None] | None = None,
        tolerance_arc_mm: float = 0.3,
        progression: Callable[[float, float], None] | None = None,
        vitesse_approche_mm_s: float = 30.0,
        continu: bool = True,
        arret_dosage: Callable[[], None] | None = None,
        decalage_arret_dosage_s: float = 0.0,
        sans_arcs: bool = False,
    ) -> None:
        """Trace le chemin : approche du 1er point en M1 (PTP, sans dosage), `au_depart()` (démarrage
        du dosage), puis lignes M2 et arcs M3 à `vitesse_mm_s` (altitude Z constante = z_mm, ou une liste : un Z par point du chemin ;
        avec `sans_arcs=True` il n'y a que des lignes, obligatoire pour un Z variable).

        continu=True : M7 (aucun arrêt entre segments, trame à valider sur le robot) ; False : un M2/M3 par
        segment (le robot s'arrête brièvement entre deux).
        Validé sur le robot réel seulement en petit (10 mm/s, plan XY) : commencer lentement.
        Un arrêt (stop_event ou R4) interrompt à la fin du segment en cours / immédiatement par R4.
        `callback(i, x, y)` est appelé pour chaque point atteint (indice dans `points`)."""
        from services.trajectoire import segmenter_chemin

        if not 0 < vitesse_mm_s <= VITESSE_MAX_MM_S:
            raise ValueError(f"speed {vitesse_mm_s} mm/s out of limits (0 < v <= {VITESSE_MAX_MM_S})")
        if not points:
            return
        segments = segmenter_chemin(points, tolerance_mm=tolerance_arc_mm, arcs=not sans_arcs,
                                    z=z_mm if isinstance(z_mm, (list, tuple)) else None)

        x0, y0 = points[0]
        if stop_event.is_set():
            return
        self._deplacer_doucement(x0, y0, _z_en(z_mm, 0), vitesse_approche_mm_s, z_en_dernier=True, stop_event=stop_event)   # approche, sans dosage
        callback(0, x0, y0)
        if self._robot.derniere_action_interrompue or stop_event.is_set():
            return
        if au_depart is not None:
            au_depart()

        fin = (arret_dosage, decalage_arret_dosage_s)
        try:
            if continu:
                self._tracer_continu(points, segments, z_mm, vitesse_mm_s, callback, stop_event, progression, fin)
            else:
                self._tracer_segments(points, segments, z_mm, vitesse_mm_s, callback, stop_event, progression, fin)
        finally:
            if arret_dosage is not None:          # filet de sécurité : arrivée, arrêt ou erreur
                arret_dosage()

    def _verifier_pas_interrompu(self) -> None:
        if self._robot.derniere_action_interrompue:
            raise RuntimeError("bead interrupted by a stop: robot paused, use “Return to start”")

    def _tracer_segments(self, points, segments, z_mm, vitesse_mm_s, callback, stop_event, progression,
                         fin_dosage=(None, 0.0)) -> None:
        """Un M2/M3 par segment : le robot s'arrête brièvement entre deux segments."""
        dernier = 0
        debut_seg = points[0]
        for seg in segments:
            if stop_event.is_set():
                break
            x, y = seg["fin"]
            dernier_seg = seg is segments[-1]
            fin_suivi = self._suivre_position([(debut_seg, seg)], vitesse_mm_s, progression,
                                              *(fin_dosage if dernier_seg else (None, 0.0)))
            try:
                if seg["type"] == "ligne":
                    self._robot.ligne_a(x, y, _z_en(z_mm, seg["i_fin"]), vitesse_mm_s)
                else:
                    mx, my = seg["milieu"]
                    z_seg = _z_en(z_mm, seg["i_fin"])
                    self._robot.arc_par((mx, my, z_seg), (x, y, z_seg), vitesse_mm_s)
            finally:
                fin_suivi.set()
            if progression is not None:
                progression(x, y)
            debut_seg = seg["fin"]
            self._verifier_pas_interrompu()
            for k in range(dernier + 1, seg["i_fin"] + 1):      # points couverts par le segment
                callback(k, points[k][0], points[k][1])
            dernier = seg["i_fin"]

    def _tracer_continu(self, points, segments, z_mm, vitesse_mm_s, callback, stop_event, progression,
                        fin_dosage=(None, 0.0)) -> None:
        """M7 : tout le chemin (ou des tronçons de 249 points max) sans arrêt entre segments.
        Arrêt (stop_event) : R4 immédiat, car on ne peut pas s'arrêter « à la fin du segment »."""
        from services.trajectoire import angle_virage_deg, longueur_segment
        R = self._robot
        max_cibles = R.M7_POINTS_MAX - 1
        i = 0
        debut_seg = points[0]
        dernier = 0
        while i < len(segments):
            if stop_event.is_set():
                break
            cibles, troncon, cout = [], [], 0
            while i < len(segments):
                seg = segments[i]
                n = 2 if seg["type"] == "arc" else 1
                if cout + n > max_cibles:
                    break
                # Virage trop serré (presque un demi-tour) : on termine le tronçon ICI (le robot s'arrête brièvement, comme avec
                # M2/M3) au lieu de lui faire enchaîner le coin en continu — un tracé de stylet avec des demi-tours a été
                # refusé par le robot (FFFF, aucun code d'erreur) ; le comportement aux coins en M7 n'est pas documenté.
                if troncon and angle_virage_deg(*troncon[-1], seg) > ANGLE_COIN_M7_MAX_DEG:
                    break
                z_seg = _z_en(z_mm, seg["i_fin"])
                if seg["type"] == "arc":
                    cibles.append((*seg["milieu"], z_seg, R.M7_ARC))
                cibles.append((*seg["fin"], z_seg, R.M7_PASSAGE))
                troncon.append((debut_seg, seg))
                debut_seg = seg["fin"]
                cout += n
                i += 1
            x, y, z, _ = cibles[-1]
            cibles[-1] = (x, y, z, R.M7_FIN)
            duree_max = sum(longueur_segment(d, sg) for d, sg in troncon) / vitesse_mm_s
            dernier_troncon = i >= len(segments)
            fin_suivi = self._suivre_position(troncon, vitesse_mm_s, progression,
                                              *(fin_dosage if dernier_troncon else (None, 0.0)))
            t0 = time.time()
            try:
                R.chemin_continu(cibles, vitesse_mm_s, timeout_s=duree_max * 2 + 30)
            except JanomeError as exc:
                contexte = self._contexte_m7(cibles, troncon[0][0], vitesse_mm_s, len(segments))
                fichier = self._sauver_m7_refuse(cibles, troncon[0][0], vitesse_mm_s, str(exc))
                print(f"[robot] M7 refused: {exc} | {contexte}" + (f" | path saved: {fichier}" if fichier else ""), flush=True)
                raise JanomeError(f"{exc} | M7 section: {contexte}") from exc
            finally:
                fin_suivi.set()
            print(f"[robot] M7: estimated duration {duree_max:.1f} s, robot answered after {time.time() - t0:.1f} s",
                  flush=True)
            if progression is not None:
                progression(x, y)
            self._verifier_pas_interrompu()
            for k in range(dernier + 1, troncon[-1][1]["i_fin"] + 1):
                callback(k, points[k][0], points[k][1])
            dernier = troncon[-1][1]["i_fin"]

    def _sauver_m7_refuse(self, cibles, depart_xy, vitesse_mm_s: float, erreur: str) -> str | None:
        """Enregistre le tronçon M7 refusé (JSON dans `logs/`) pour pouvoir le rejouer et comprendre le refus. Jamais bloquant."""
        try:
            import json
            DOSSIER_LOGS.mkdir(parents=True, exist_ok=True)
            chemin = DOSSIER_LOGS / time.strftime("m7-refuse-%Y%m%d-%H%M%S.json")
            chemin.write_text(json.dumps({"erreur": erreur, "vitesse_mm_s": vitesse_mm_s, "depart_xy": list(depart_xy),
                                          "cibles": [list(c) for c in cibles]}, ensure_ascii=False, indent=1), encoding="utf-8")
            return str(chemin)
        except Exception:                                  # noqa: BLE001
            return None

    def _contexte_m7(self, cibles, depart_xy, vitesse_mm_s: float, nb_segments: int) -> str:
        """Résumé d'un tronçon M7 refusé (pour le diagnostic) : taille, plus petit pas, position réelle du robot."""
        pts = [depart_xy] + [(x, y) for x, y, _z, _t in cibles]
        pas = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts, pts[1:])]
        arcs = sum(1 for *_, t in cibles if t == self._robot.M7_ARC)
        texte = (f"{len(cibles)} target points including {arcs} arc(s) out of {nb_segments} segment(s) in total, "
                 f"speed {vitesse_mm_s:g} mm/s, smallest step {min(pas):.2f} mm, "
                 f"1st target point ({cibles[0][0]:.1f}; {cibles[0][1]:.1f})")
        try:
            p = self._robot.position()
            texte += f", robot at ({p['x_mm']:.1f}; {p['y_mm']:.1f}; Z {p['z_mm']:.1f})"
        except Exception:                                  # noqa: BLE001 — le diagnostic ne doit jamais masquer l'erreur d'origine
            pass
        return texte

    def _deplacer_doucement(self, x: float, y: float, z: float, vitesse_mm_s: float,
                            z_en_dernier: bool, stop_event: threading.Event | None = None) -> None:
        """Déplacement à vitesse maîtrisée (M2, alors que M1 va à la vitesse du robot, brutale).
        z_en_dernier=True : XY à l'altitude courante puis descente ; sinon : montée en Z puis XY
        (la pointe ne traîne jamais à l'horizontale dans le cordon / ne descend pas en diagonale)."""
        v = min(max(vitesse_mm_s, 1.0), VITESSE_MAX_MM_S)
        cur = self._robot.position()
        cx, cy, cz = cur.get("x_mm", x), cur.get("y_mm", y), cur.get("z_mm", z)

        def aller(px: float, py: float, pz: float, depuis: tuple) -> tuple | None:
            """None = arrêt : ne JAMAIS envoyer la branche suivante après un ARRÊT (la pointe resterait à mi-hauteur, puis
            partirait en XY dans la matière) ni après une interruption du robot (R4 reçu hors de ce fil)."""
            if stop_event is not None and stop_event.is_set():
                return None
            if max(abs(px - depuis[0]), abs(py - depuis[1]), abs(pz - depuis[2])) > 0.01:
                self._robot.ligne_a(px, py, pz, v)
                if stop_event is not None and stop_event.is_set():
                    return None
                if getattr(self._robot, "derniere_action_interrompue", False):
                    raise RuntimeError("move interrupted (robot stopped): send the robot back to the start before trying again")
            return (px, py, pz)

        pos = (cx, cy, cz)
        if z_en_dernier:
            pos = aller(x, y, cz, pos)
            if pos is not None:
                aller(x, y, z, pos)
        else:
            pos = aller(cx, cy, z, pos)
            if pos is not None:
                aller(x, y, z, pos)

    def deplacer_a(self, x: float, y: float, z: float, vitesse_mm_s: float, z_en_dernier: bool,
                   stop_event: threading.Event | None = None) -> None:
        """Déplacement à vitesse maîtrisée vers (x, y, z), repère robot : montée en Z puis XY (`z_en_dernier=False`,
        pour dégager avant de se déplacer) ou XY puis descente (`z_en_dernier=True`, pour se poser sur un point)."""
        self._deplacer_doucement(x, y, z, vitesse_mm_s, z_en_dernier, stop_event)

    def retour_position_initiale(self, vitesse_mm_s: float = 30.0) -> None:
        """Après un tracé terminé : le robot dégage la pièce en revenant à la position initiale
        (0, 0, 0 = position après initialisation), à vitesse maîtrisée : Z d'abord, puis XY."""
        self._deplacer_doucement(*POSITION_INITIALE, vitesse_mm_s, z_en_dernier=False)

    @staticmethod
    def _suivre_position(troncon, vitesse_mm_s, progression, a_la_fin=None,
                         decalage_s: float = 0.0) -> threading.Event:
        """Pendant qu'un tronçon s'exécute (appel bloquant), publie une position ESTIMÉE
        (temps écoulé x vitesse) toutes les 100 ms : la liaison est occupée, le robot ne peut pas
        être lu. `progression` peut renvoyer une période plus courte (en s) pour la position suivante.
        `troncon` = liste de (point de départ, segment). Retourne l'événement d'arrêt."""
        fin = threading.Event()
        if progression is None and a_la_fin is None:
            return fin
        from services.trajectoire import longueur_segment, point_sur_segment
        longueurs = [longueur_segment(d, sg) for d, sg in troncon]
        total = sum(longueurs)
        t0 = time.time()

        def boucle() -> None:
            termine = False
            periode = 0.1
            while not fin.wait(periode):
                # a_la_fin (arrêt du dosage) : à l'arrivée ESTIMÉE (longueur / vitesse), sans attendre la
                # réponse du robot qui peut arriver bien après l'arrêt réel du mouvement
                if a_la_fin is not None and not termine and time.time() - t0 >= total / vitesse_mm_s + decalage_s:
                    termine = True
                    try:
                        a_la_fin()
                    except Exception:
                        pass
                if progression is None:
                    continue
                s = min((time.time() - t0) * vitesse_mm_s, total)      # jusqu'au bout : la rampe de fin s'y joue
                for (d, sg), lg in zip(troncon, longueurs):
                    if s <= lg or (d, sg) is troncon[-1]:
                        break
                    s -= lg
                try:
                    voulue = progression(*point_sur_segment(d, sg, s))
                except Exception:
                    voulue = None
                periode = min(0.1, max(0.02, voulue)) if isinstance(voulue, float) else 0.1

        threading.Thread(target=boucle, daemon=True, name="suivi-position").start()
        return fin

    def arret_urgence(self) -> None:
        if self._jog_actif:
            try:
                self.jog_arreter()
            except Exception:
                pass
        try:
            self._robot.arret_temporaire()
        except Exception:
            pass

    def close(self) -> None:
        try:
            self._robot.close()
        except Exception:
            pass
