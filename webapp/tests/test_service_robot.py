"""Tests du service robot (wrapper JanomeEthernet)."""
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))


def test_executer_chemin_sim_appelle_callback():
    from services.robot import ServiceRobot
    robot = ServiceRobot(sim=True)
    appels = []
    robot.executer_chemin(
        [(10.0, 20.0), (30.0, 40.0)],
        z_mm=5.0,
        vitesse_mm_s=50.0,
        callback=lambda i, x, y: appels.append((i, x, y)),
        stop_event=threading.Event(),
    )
    assert len(appels) == 2
    assert appels[0] == (0, 10.0, 20.0)
    assert appels[1] == (1, 30.0, 40.0)


def test_arret_urgence_ne_leve_pas():
    from services.robot import ServiceRobot
    robot = ServiceRobot(sim=True)
    robot.arret_urgence()


def test_stop_event_coupe_execution():
    from services.robot import ServiceRobot
    robot = ServiceRobot(sim=True)
    stop = threading.Event()
    appels = []

    def cb(i, x, y):
        appels.append(i)
        if i == 0:
            stop.set()

    robot.executer_chemin(
        [(0.0, 0.0), (10.0, 0.0), (20.0, 0.0), (30.0, 0.0)],
        z_mm=5.0,
        vitesse_mm_s=50.0,
        callback=cb,
        stop_event=stop,
    )
    assert len(appels) == 1


def test_statut_retourne_dict():
    from services.robot import ServiceRobot
    robot = ServiceRobot(sim=True)
    s = robot.statut()
    assert isinstance(s, dict)


# ------------------------------------------------------------------ actions de fond
import time

import pytest

from banc.janome import JanomeError


def _attendre(cond, delai=3.0):
    t0 = time.time()
    while not cond() and time.time() - t0 < delai:
        time.sleep(0.01)
    return cond()


def _sim():
    from services.robot import ServiceRobot
    return ServiceRobot(sim=True)


def test_lancer_programme_sim_va_au_bout():
    robot = _sim()
    robot.lancer_programme(12)
    assert _attendre(lambda: not robot.execution()["en_cours"])
    e = robot.execution()
    assert e["erreur"] is None and e["programme"] == 12 and e["interrompu"] is False
    assert robot.statut()["programme"] == 12


def test_lancer_programme_refuse_si_non_arme():
    robot = _sim()
    robot.desarmer()
    with pytest.raises(PermissionError):
        robot.lancer_programme(12)
    with pytest.raises(PermissionError):
        robot.initialiser()


def test_lancer_programme_refuse_si_occupe_et_statut_perime():
    robot = _sim()
    lache = threading.Event()

    def demarrer_bloquant():
        robot._robot._action_en_cours = True     # comme un vrai R3 qui bloque la liaison
        lache.wait(3)
        robot._robot._action_en_cours = False

    robot._robot.demarrer = demarrer_bloquant
    robot.lancer_programme(12)
    assert _attendre(lambda: robot._robot._action_en_cours)
    with pytest.raises(RuntimeError):
        robot.lancer_programme(13)
    assert robot.statut().get("perime") is True      # ne bloque pas, dernières valeurs lues
    assert robot.position().get("perime") is True
    lache.set()
    assert _attendre(lambda: not robot.execution()["en_cours"])


def test_erreur_du_programme_est_rapportee():
    robot = _sim()

    def plante():
        raise JanomeError("FFFF")

    robot._robot.demarrer = plante
    robot.lancer_programme(12)
    assert _attendre(lambda: not robot.execution()["en_cours"])
    assert "FFFF" in robot.execution()["erreur"]


def test_selection_programme_verifiee_par_b1_si_r1_muet():
    robot = _sim()

    def r1_muet(_n):
        raise JanomeError("timeout : pas de réponse")

    robot._robot.changer_programme = r1_muet
    robot._robot._sock._interne._programme = 7        # le robot l'a bien sélectionné quand même
    robot.selectionner_programme(7, attente_s=1.0)    # ne lève pas
    with pytest.raises(JanomeError):
        robot.selectionner_programme(8, attente_s=0.5)


def test_arreter_toujours_permis():
    robot = _sim()
    robot.desarmer()
    robot.arreter()


def test_annuler_cycle_refuse_si_pas_en_pause():
    robot = _sim()
    with pytest.raises(RuntimeError):
        robot.annuler_cycle()          # standby : rien à annuler


def test_m7_refuse_ajoute_le_contexte_du_troncon(tmp_path, monkeypatch):
    """FFFF sur M7 : le message dit la taille du tronçon, le plus petit pas et la position réelle du robot."""
    import services.robot as mod
    from services.robot import ServiceRobot
    monkeypatch.setattr(mod, "DOSSIER_LOGS", tmp_path)
    s = ServiceRobot(sim=True)
    s.armer()

    def refuse(cibles, vitesse, timeout_s=0):
        raise JanomeError("robot a retourné FFFF sur M7 (erreur de cycle F2 = 0002)")
    s._robot.chemin_continu = refuse
    pts = [(10.0, 10.0), (20.0, 10.0), (30.0, 10.0)]
    with pytest.raises(JanomeError) as exc:
        s.executer_chemin(pts, 5.0, 10.0, lambda *a: None, __import__("threading").Event(), continu=True)
    msg = str(exc.value)
    assert "FFFF" in msg and "F2 = 0002" in msg and "smallest step" in msg and "robot at (" in msg
    sauves = list(tmp_path.glob("m7-refuse-*.json"))                     # le tracé refusé est gardé pour être rejoué
    assert len(sauves) == 1 and '"cibles"' in sauves[0].read_text(encoding="utf-8")


def _appels_m7(points, vitesse=10.0):
    """Lance un tracé continu en simulation et renvoie la liste des tronçons M7 envoyés (cibles de chacun)."""
    import threading
    from services.robot import ServiceRobot
    s = ServiceRobot(sim=True)
    s.armer()
    envoyes = []
    vrai = s._robot.chemin_continu

    def espion(cibles, v, timeout_s=0):
        envoyes.append(list(cibles))
        return vrai(cibles, v, timeout_s=timeout_s)
    s._robot.chemin_continu = espion
    s.executer_chemin(points, 5.0, vitesse, lambda *a: None, threading.Event(), continu=True)
    return envoyes


def test_m7_un_coin_droit_reste_continu():
    L = [(10.0 + i, 10.0) for i in range(0, 31)] + [(40.0, 10.0 + i) for i in range(1, 31)]
    assert len(_appels_m7(L)) == 1


def test_m7_un_demi_tour_coupe_le_chemin_en_deux_commandes():
    """Aller 30 mm puis retour quasi sur place : le virage (~170°) n'est pas enchaîné en continu."""
    aller = [(10.0 + i, 10.0) for i in range(0, 31)]
    retour = [(40.0 - i, 10.4) for i in range(1, 31)]
    appels = _appels_m7(aller + retour)
    assert len(appels) == 2
    assert all(c[-1][3] == 2 for c in appels)                     # chaque tronçon se termine par un point FIN


def test_angle_virage():
    from services.trajectoire import angle_virage_deg
    a = {"type": "ligne", "fin": (10.0, 0.0)}
    assert angle_virage_deg((0.0, 0.0), a, {"type": "ligne", "fin": (20.0, 0.0)}) == pytest.approx(0.0, abs=1e-6)
    assert angle_virage_deg((0.0, 0.0), a, {"type": "ligne", "fin": (10.0, 10.0)}) == pytest.approx(90.0, abs=1e-6)
    assert angle_virage_deg((0.0, 0.0), a, {"type": "ligne", "fin": (0.0, 0.5)}) > 170.0


def _m7_z(points, z_mm, sans_arcs=False, continu=True):
    """Trace en simulation avec un Z par point ; renvoie (tronçons M7, appels ligne_a, appels arc_par)."""
    import threading
    from services.robot import ServiceRobot
    s = ServiceRobot(sim=True)
    s.armer()
    m7, lignes, arcs = [], [], []
    vrai_m7, vrai_l, vrai_a = s._robot.chemin_continu, s._robot.ligne_a, s._robot.arc_par
    s._robot.chemin_continu = lambda c, v, timeout_s=0: (m7.append(list(c)), vrai_m7(c, v, timeout_s=timeout_s))[1]
    s._robot.ligne_a = lambda x, y, z, v: (lignes.append((x, y, z)), vrai_l(x, y, z, v))[1]
    s._robot.arc_par = lambda m, f, v: (arcs.append((m, f)), vrai_a(m, f, v))[1]
    s.executer_chemin(points, z_mm, 40.0, lambda *a: None, threading.Event(), continu=continu, sans_arcs=sans_arcs)
    return m7, lignes, arcs


DROITE = [(10.0 + i, 10.0) for i in range(0, 41)]


def test_z_variable_m7_chaque_cible_porte_son_z_et_croit():
    zs = [10.0 + 0.5 * i for i in range(41)]                       # 10 -> 30
    m7, _, _ = _m7_z(DROITE, zs, sans_arcs=True)
    z_cibles = [c[2] for t in m7 for c in t]
    assert z_cibles and all(10.0 <= z <= 30.0 for z in z_cibles)
    assert z_cibles == sorted(z_cibles)
    assert z_cibles[-1] == pytest.approx(30.0)


def test_z_variable_pas_d_arc_meme_sur_un_demi_cercle():
    import math
    cercle = [(50.0 + 20 * math.cos(math.pi * i / 40), 50.0 + 20 * math.sin(math.pi * i / 40)) for i in range(41)]
    m7, _, _ = _m7_z(cercle, [10.0 + 0.2 * i for i in range(41)], sans_arcs=True)
    assert all(c[3] != 1 for t in m7 for c in t)                   # M7_ARC absent (valeur du drapeau d'arc)
    _, _, arcs = _m7_z(cercle, [10.0 + 0.2 * i for i in range(41)], sans_arcs=True, continu=False)
    assert arcs == []


def test_z_variable_segments_m2_ligne_a_recoit_chaque_z():
    _, lignes, _ = _m7_z(DROITE, [10.0 + 0.5 * i for i in range(41)], sans_arcs=True, continu=False)
    assert lignes and lignes[-1][2] == pytest.approx(30.0)


def test_z_constant_est_inchange_avec_un_float():
    m7, _, _ = _m7_z(DROITE, 5.0)
    assert all(c[2] == 5.0 for t in m7 for c in t)


def test_segmenter_sans_arcs_ne_produit_que_des_lignes():
    import math
    from services.trajectoire import segmenter_chemin
    cercle = [(50.0 + 20 * math.cos(math.pi * i / 40), 50.0 + 20 * math.sin(math.pi * i / 40)) for i in range(41)]
    assert any(s["type"] == "arc" for s in segmenter_chemin(cercle, tolerance_mm=0.5))
    assert all(s["type"] == "ligne" for s in segmenter_chemin(cercle, tolerance_mm=0.5, arcs=False))


def test_aller_au_dessus_monte_a_z_puis_se_place_en_xy():
    import time
    from services.robot import ServiceRobot
    s = ServiceRobot(sim=True)
    s.armer()
    s.aller_au_dessus(30.0, 40.0, 5.0, 30.0)
    t0 = time.time()
    while s.execution()["en_cours"] and time.time() - t0 < 10:
        time.sleep(0.02)
    p = s.position()
    assert (p["x_mm"], p["y_mm"], p["z_mm"]) == (30.0, 40.0, 5.0)


def test_aller_au_dessus_refuse_si_non_arme():
    from services.robot import ServiceRobot
    s = ServiceRobot(sim=True)
    s.desarmer()                                   # le robot simulé est armé d'office
    with pytest.raises(PermissionError):
        s.aller_au_dessus(30.0, 40.0, 5.0, 30.0)


def test_aller_par_le_haut_monte_traverse_puis_descend_a_la_verticale():
    """Approche d'un coin pour mesurer le zéro : jamais de trajet latéral bas (monter, XY en haut, descendre)."""
    import time
    from services.robot import ServiceRobot
    s = ServiceRobot(sim=True)
    s.armer()
    s._robot.ligne_a(10.0, 10.0, 50.0, 30.0)                 # pointe près du plateau (dernier coin mesuré)
    vus = []
    origine = s._robot.ligne_a
    s._robot.ligne_a = lambda x, y, z, v: (vus.append((x, y, z)), origine(x, y, z, v))[1]
    s.aller_par_le_haut(200.0, 30.0, 42.0, 0.0, 30.0)
    t0 = time.time()
    while s.execution()["en_cours"] and time.time() - t0 < 10:
        time.sleep(0.02)
    assert vus == [(10.0, 10.0, 0.0), (200.0, 30.0, 0.0), (200.0, 30.0, 42.0)]
