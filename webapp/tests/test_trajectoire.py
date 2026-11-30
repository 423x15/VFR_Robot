"""Tests du service trajectoire : Douglas-Peucker + générateurs de formes + API."""
import math
import pytest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))


def test_douglas_peucker_reduit_ligne_droite():
    from services.trajectoire import douglas_peucker
    pts = [(float(i), 0.0) for i in range(100)]
    assert len(douglas_peucker(pts, 0.1)) == 2


def test_douglas_peucker_conserve_points_anguleux():
    from services.trajectoire import douglas_peucker
    pts = [(0.0, 0.0), (50.0, 0.0), (50.0, 50.0), (100.0, 50.0)]
    assert len(douglas_peucker(pts, 0.1)) == 4


def test_douglas_peucker_liste_vide():
    from services.trajectoire import douglas_peucker
    assert douglas_peucker([], 1.0) == []


def test_clamp_points():
    from services.trajectoire import clamp_points
    pts = [(-10.0, 500.0), (200.0, 200.0)]
    result = clamp_points(pts, 0, 400, 0, 400)
    assert result[0] == (0.0, 400.0)
    assert result[1] == (200.0, 200.0)


def test_gen_ligne_longueur():
    from services.trajectoire import gen_ligne
    pts = gen_ligne(100.0, 0.0, 0.0, 0.0)
    assert pts[0] == (0.0, 0.0)
    assert abs(pts[-1][0] - 100.0) < 1.5


def test_gen_ligne_angle_90():
    from services.trajectoire import gen_ligne
    pts = gen_ligne(50.0, 90.0, 0.0, 0.0)
    assert abs(pts[-1][0]) < 1.0
    assert abs(pts[-1][1] - 50.0) < 1.5


def test_gen_cercle_ferme():
    from services.trajectoire import gen_cercle
    pts = gen_cercle(200.0, 200.0, 50.0)
    dx = pts[0][0] - pts[-1][0]
    dy = pts[0][1] - pts[-1][1]
    assert math.sqrt(dx**2 + dy**2) < 2.0


def test_gen_cercle_rayon():
    from services.trajectoire import gen_cercle
    pts = gen_cercle(0.0, 0.0, 30.0)
    for x, y in pts:
        assert abs(math.sqrt(x**2 + y**2) - 30.0) < 1.0


def test_gen_rectangle_ferme():
    from services.trajectoire import gen_rectangle
    pts = gen_rectangle(100.0, 50.0, 0.0, 0.0)
    dx = pts[0][0] - pts[-1][0]
    dy = pts[0][1] - pts[-1][1]
    assert math.sqrt(dx**2 + dy**2) < 2.0


def test_gen_sinusoide_longueur():
    from services.trajectoire import gen_sinusoide
    pts = gen_sinusoide(100.0, 10.0, 0.05, 0.0, 0.0)
    assert pts[0] == (0.0, 0.0)
    assert abs(pts[-1][0] - 100.0) < 1.5


def test_clamp_points_ne_modifie_pas_dans_limites():
    from services.trajectoire import clamp_points
    pts = [(100.0, 100.0), (300.0, 300.0)]
    assert clamp_points(pts, 0, 400, 0, 400) == pts


# ------------------------------------------------------------------ API trajectoire

def _make_client():
    import main
    import api.trajectoire as mod
    mod._en_cours = False
    mod._robot = None
    mod._doseur = None
    from fastapi.testclient import TestClient
    return TestClient(main.app), mod


def test_statut_en_cours_false_par_defaut():
    client, _ = _make_client()
    r = client.get("/api/statut")
    assert r.status_code == 200
    assert r.json()["en_cours"] is False


def test_post_trajectoire_409_si_en_cours():
    client, mod = _make_client()
    mod._en_cours = True
    r = client.post("/api/trajectoire", json={"points": [[0, 0], [10, 0]]})
    assert r.status_code == 409
    mod._en_cours = False


def test_post_stop_retourne_ok():
    client, _ = _make_client()
    r = client.post("/api/stop")
    assert r.status_code == 200
    assert r.json()["ok"] is True


def test_post_trajectoire_422_si_point_mal_forme():
    client, _ = _make_client()
    r = client.post("/api/trajectoire", json={"points": [[0], [10, 0]]})
    assert r.status_code == 422


# ------------------------------------------------------------------ executer_cordon stop path

class _FauxRelay:
    def flash_on(self, ch, duree): pass
    def eteindre(self, ch): pass

class _FauxDoseur:
    CH_DOSAGE = 1
    relay = _FauxRelay()
    def arret_urgence(self): pass
    def retraire(self, duree): pass
    def attendre_suckback(self, plafond_s=5.0): pass
    def doser(self, duree): pass
    def couper_dosage(self): pass

_CFG_TEST = {
    "z_depot_mm": 5.0,
    "vitesse_avance_mm_s": 50.0,
    "limites": {"x_min": 0, "x_max": 400, "y_min": 0, "y_max": 400},
    "simplification_tolerance_mm": 0.1,
    "materiau": {"duree_retrait_s": 0.01, "pause_avant_retrait_s": 0.0},
}


def test_executer_cordon_stop_ne_appelle_pas_on_fin():
    import threading
    from services.trajectoire import executer_cordon

    class RobotStop:
        def executer_chemin(self, points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None, **kw):
            stop_event.set()

    stop = threading.Event()
    fin_appele = []

    executer_cordon(
        [(0.0, 0.0), (100.0, 0.0)],
        RobotStop(), _FauxDoseur(), _CFG_TEST,
        on_point=lambda i, x, y: None,
        on_fin=lambda: fin_appele.append(True),
        on_erreur=lambda msg: None,
        stop_event=stop,
    )

    assert fin_appele == [], "on_fin ne doit pas être appelé après un stop"


def test_executer_cordon_completion_normale_appelle_on_fin():
    import threading
    from services.trajectoire import executer_cordon

    class RobotOK:
        def executer_chemin(self, points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None, **kw):
            for i, (x, y) in enumerate(points):
                callback(i, x, y)

    fin_appele = []

    executer_cordon(
        [(0.0, 0.0), (100.0, 0.0)],
        RobotOK(), _FauxDoseur(), _CFG_TEST,
        on_point=lambda i, x, y: None,
        on_fin=lambda: fin_appele.append(True),
        on_erreur=lambda msg: None,
        stop_event=threading.Event(),
    )

    assert fin_appele == [True], "on_fin doit être appelé sur completion normale"


# ------------------------------------------------------------------ interpoler_tensions

def test_interpoler_tensions_identique_si_meme_points():
    from services.trajectoire import interpoler_tensions
    pts = [(0.0, 0.0), (50.0, 0.0), (100.0, 0.0)]
    t = [1.0, 5.0, 10.0]
    result = interpoler_tensions(t, pts, pts)
    assert len(result) == 3
    assert abs(result[0] - 1.0) < 1e-9
    assert abs(result[1] - 5.0) < 1e-9
    assert abs(result[2] - 10.0) < 1e-9


def test_interpoler_tensions_interpolation_lineaire():
    from services.trajectoire import interpoler_tensions
    pts_bruts = [(float(i * 25), 0.0) for i in range(5)]
    tensions = [0.0, 2.0, 4.0, 6.0, 8.0]
    pts_simpl = [(0.0, 0.0), (50.0, 0.0), (100.0, 0.0)]
    result = interpoler_tensions(tensions, pts_bruts, pts_simpl)
    assert len(result) == 3
    assert abs(result[0] - 0.0) < 1e-9
    assert abs(result[1] - 4.0) < 1e-9
    assert abs(result[2] - 8.0) < 1e-9


def test_executer_cordon_applique_tensions_pendant_le_mouvement():
    """Le débit suit la POSITION du robot (progression), pas la fin du tronçon."""
    import threading
    from services.trajectoire import executer_cordon

    debits_pendant = []

    class RobotOK2:
        def executer_chemin(self, points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None,
                            progression=None, **kw):
            au_depart()
            for x in (0.0, 25.0, 50.0, 75.0, 100.0):          # positions estimées successives
                progression(x, 0.0)
                debits_pendant.append(debits[-1])
            for i, (x, y) in enumerate(points):
                callback(i, x, y)

    debits = []

    class FauxDoseurAO:
        CH_DOSAGE = 1
        relay = _FauxRelay()
        def arret_urgence(self): pass
        def retraire(self, duree): pass
        def attendre_suckback(self, plafond_s=5.0): pass
        def doser(self, duree): pass
        def couper_dosage(self): pass
        def regler_debit(self, v): debits.append(v)

    executer_cordon(
        [(0.0, 0.0), (100.0, 0.0)],
        RobotOK2(), FauxDoseurAO(), _CFG_TEST,
        on_point=lambda i, x, y: None,
        on_fin=lambda: None,
        on_erreur=lambda msg: None,
        stop_event=threading.Event(),
        tensions=[3.0, 7.0],
    )

    assert debits_pendant == sorted(debits_pendant)
    assert abs(debits_pendant[0] - 3.0) < 0.1
    assert abs(debits_pendant[2] - 5.0) < 0.1                 # mi-parcours : 5 V
    assert abs(debits_pendant[-1] - 7.0) < 0.1


# ------------------------------------------------------------------ executer_cordon avec calibration
def _cfg_calibre():
    from services.calibration import calculer_calibration
    cfg = dict(_CFG_TEST)
    cfg["limites_robot"] = {"x": [0, 300], "y": [0, 320], "z": [0, 100]}
    cfg["calibration"] = calculer_calibration(
        {"arriere_gauche": (10, 20), "arriere_droit": (110, 20), "avant_gauche": (10, 70)})
    return cfg


class _RobotCapture:
    def __init__(self):
        self.appels = []

    def executer_chemin(self, points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None, progression=None, **kw):
        self.appels.append(list(points))
        if progression is not None:
            progression(100.0, 60.0)


class _DoseurCompteur(_FauxDoseur):
    def __init__(self):
        self.touche = False

    def regler_debit(self, v):
        self.touche = True

    def arret_urgence(self):
        self.touche = True


def test_executer_cordon_calibre_refuse_hors_plateau_sans_rien_toucher():
    import threading
    from services.trajectoire import executer_cordon
    robot, doseur, erreurs = _RobotCapture(), _DoseurCompteur(), []
    executer_cordon([(10.0, 10.0), (150.0, 10.0)], robot, doseur, _cfg_calibre(),
                    on_point=lambda *a: None, on_fin=lambda: erreurs.append("fin"),
                    on_erreur=erreurs.append, stop_event=threading.Event())
    assert robot.appels == [] and doseur.touche is False
    assert len(erreurs) == 1 and "outside the table" in erreurs[0] and "2" in erreurs[0]


def test_executer_cordon_calibre_envoie_les_points_robot_et_rend_des_coordonnees_canvas():
    import threading
    from services.trajectoire import executer_cordon
    robot, positions = _RobotCapture(), []
    executer_cordon([(10.0, 10.0), (90.0, 40.0)], robot, _DoseurCompteur(), _cfg_calibre(),
                    on_point=lambda *a: None, on_fin=lambda: None, on_erreur=lambda m: None,
                    stop_event=threading.Event(), on_position=lambda x, y: positions.append((x, y)))
    envoyes = robot.appels[0]
    assert envoyes[0] == pytest.approx((20.0, 30.0), abs=0.5)      # canvas (10,10) -> robot (10+10, 20+10)
    assert envoyes[-1] == pytest.approx((100.0, 60.0), abs=0.5)    # canvas (90,40)
    assert positions[0] == pytest.approx((90.0, 40.0), abs=0.01)   # robot (100,60) -> canvas (90,40)


def test_executer_cordon_sans_calibration_garde_le_comportement_actuel():
    import threading
    from services.trajectoire import executer_cordon
    cfg = dict(_CFG_TEST, inverser_y=True)
    robot = _RobotCapture()
    executer_cordon([(10.0, 10.0), (50.0, 10.0)], robot, _DoseurCompteur(), cfg,
                    on_point=lambda *a: None, on_fin=lambda: None, on_erreur=lambda m: None,
                    stop_event=threading.Event())
    assert robot.appels[0][0] == pytest.approx((10.0, 390.0), abs=0.5)   # miroir Y autour du centre 0-400


def test_executer_cordon_sans_dosage_ne_donne_pas_de_depart_au_dosage():
    import threading
    from services.trajectoire import executer_cordon

    class RobotAuDepart:
        def __init__(self):
            self.au_depart = "pas appelé"

        def executer_chemin(self, points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None, **kw):
            self.au_depart = au_depart

    robot = RobotAuDepart()
    executer_cordon([(0.0, 0.0), (50.0, 0.0)], robot, _DoseurCompteur(), _CFG_TEST,
                    on_point=lambda *a: None, on_fin=lambda: None, on_erreur=lambda m: None,
                    stop_event=threading.Event(), dosage=False)
    assert robot.au_depart is None                          # aucun dosage : essai à blanc


def test_trajectoire_body_accepte_essai_a_blanc():
    from api.trajectoire import TrajectoireBody
    b = TrajectoireBody(points=[(0, 0), (1, 1)], sans_dosage=True, vitesse_mm_s=10)
    assert b.sans_dosage is True and b.vitesse_mm_s == 10


def test_executer_cordon_sans_dosage_ne_fait_pas_de_retrait():
    import threading
    from services.trajectoire import executer_cordon

    class DoseurRetraits(_DoseurCompteur):
        def __init__(self):
            super().__init__()
            self.retraits = 0

        def retraire(self, duree):
            self.retraits += 1

    doseur, fins = DoseurRetraits(), []
    executer_cordon([(0.0, 0.0), (50.0, 0.0)], _RobotCapture(), doseur, _CFG_TEST,
                    on_point=lambda *a: None, on_fin=lambda: fins.append(1), on_erreur=lambda m: None,
                    stop_event=threading.Event(), dosage=False)
    assert fins == [1] and doseur.retraits == 0
