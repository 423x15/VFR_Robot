"""Exécution multi-éléments (plan 4) : points de dosage, liste d'éléments, route. Robot et doseur factices ou simulés."""
import sys
import threading
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

CFG = {
    "z_depot_mm": 56.0, "vitesse_avance_mm_s": 50.0, "vitesse_approche_mm_s": 30.0,
    "limites": {"x_min": 0, "x_max": 400, "y_min": 0, "y_max": 400},
    "simplification_tolerance_mm": 0.5,
    "materiau": {"duree_retrait_s": 0.01, "pause_avant_retrait_s": 0.0, "tension_debit_V": 0.5},
}


class Journal(list):
    """Liste ordonnée des appels robot + doseur."""


class FauxRobot:
    def __init__(self, journal, arreter_pendant=None):
        self.j = journal
        self.arreter_pendant = arreter_pendant

    def deplacer_a(self, x, y, z, vitesse_mm_s, z_en_dernier):
        self.j.append(f"deplacer_a({x:g},{y:g},{z:g},z_en_dernier={z_en_dernier})")

    def retour_position_initiale(self, vitesse=30.0):
        self.j.append("retour_origine")

    def executer_chemin(self, points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None, **kw):
        self.j.append(f"chemin({points[0][0]:g},{points[0][1]:g}->{points[-1][0]:g},{points[-1][1]:g},z={z_mm:g},v={vitesse_mm_s:g})")
        if self.arreter_pendant is not None:
            if isinstance(self.arreter_pendant, Exception):
                raise self.arreter_pendant
            stop_event.set()
            return
        if au_depart is not None:
            au_depart()
        if kw.get("arret_dosage") is not None:
            kw["arret_dosage"]()

    def arret_urgence(self): self.j.append("arret_urgence")


class FauxDoseur:
    CH_DOSAGE = 1

    def __init__(self, journal, erreur_doser=None):
        self.j = journal
        self.erreur_doser = erreur_doser

    def attendre_suckback(self, plafond_s=5.0): self.j.append("attendre_suckback")
    def regler_debit(self, v): self.j.append(f"regler_debit({v:g})")

    def doser(self, duree):
        if self.erreur_doser:
            raise self.erreur_doser
        self.j.append(f"doser({duree:g})")

    def couper_dosage(self): self.j.append("couper_dosage")
    def retraire(self, duree): self.j.append(f"retraire({duree:g})")
    def arret_urgence(self): self.j.append("arret_urgence")


# ---------------------------------------------------------------- Tâche 1 : point de dosage

def _point(j, stop=None, sans_dosage=False, doseur=None):
    from services.trajectoire import executer_point
    executer_point(10.0, 20.0, 0.05, 3.0, 56.0, 46.0, FauxRobot(j), doseur or FauxDoseur(j), CFG,
                   stop or threading.Event(), sans_dosage)


def test_point_sequence_complete():
    j = Journal(); _point(j)
    assert j == ["deplacer_a(10,20,46,z_en_dernier=False)", "deplacer_a(10,20,56,z_en_dernier=True)",
                 "attendre_suckback", "regler_debit(3)", "doser(0.05)", "couper_dosage", "retraire(0.01)",
                 "regler_debit(0.5)", "deplacer_a(10,20,46,z_en_dernier=False)"]


def test_point_a_blanc_ne_dose_pas():
    j = Journal(); _point(j, sans_dosage=True)
    assert j == ["deplacer_a(10,20,46,z_en_dernier=False)", "deplacer_a(10,20,56,z_en_dernier=True)",
                 "deplacer_a(10,20,46,z_en_dernier=False)"]


def test_point_arret_deja_demande_ne_fait_rien():
    j = Journal(); stop = threading.Event(); stop.set()
    _point(j, stop=stop)
    assert j == []


def test_point_arret_pendant_le_dosage_coupe_et_ne_remonte_pas():
    from services.trajectoire import executer_point
    j = Journal(); stop = threading.Event()
    threading.Timer(0.05, stop.set).start()
    executer_point(10.0, 20.0, 5.0, 3.0, 56.0, 46.0, FauxRobot(j), FauxDoseur(j), CFG, stop, False)
    assert "couper_dosage" in j
    assert not any(a.startswith("retraire") for a in j)
    assert j[-1] == "couper_dosage"


def test_point_defaut_doseur_coupe_puis_remonte_l_erreur():
    from services.doseur import DefautDoseur
    j = Journal()
    with pytest.raises(DefautDoseur):
        _point(j, doseur=FauxDoseur(j, erreur_doser=DefautDoseur("DI2")))
    assert "couper_dosage" in j and not any(a.startswith("retraire") for a in j)


def test_service_robot_deplacer_a_en_simulation():
    from services.robot import ServiceRobot
    r = ServiceRobot(sim=True)
    r.deplacer_a(10.0, 20.0, 5.0, 30.0, z_en_dernier=False)
    p = r.position()
    assert (p["x_mm"], p["y_mm"], p["z_mm"]) == (10.0, 20.0, 5.0)


# ---------------------------------------------------------------- Tâche 2 : liste d'éléments

CFG_CAL = {**CFG, "pre_dosage_s": 0.0,
           "calibration": {"origine": [0.0, 0.0], "eu": [1.0, 0.0], "ev": [0.0, 1.0],
                           "largeur_mm": 320.0, "profondeur_mm": 300.0},
           "limites_robot": {"x": [0, 300], "y": [0, 320], "z": [0, 100]}}


def cordon(pts, **kw):
    return {"type": "cordon", "points": pts, "tensions": [3.0] * len(pts), "vitesse_mm_s": 50.0, "z_depot_mm": 56.0, **kw}


def point(x, y, **kw):
    return {"type": "point", "x": x, "y": y, "duree_s": 0.05, "debit_v": 3.0, "z_depot_mm": 56.0, **kw}


@pytest.mark.parametrize("elements, z_dep, cfg, attendu", [
    ([], 46.0, CFG_CAL, "aucun élément"),
    ([point(10, 10)], 46.0, CFG, "calibr"),                                    # plateau non calibré : refusé
    ([point(10, 10)], 56.0, CFG_CAL, "plus petit"),                            # Z de déplacement = Z de dépôt
    ([point(10, 10)], 60.0, CFG_CAL, "plus petit"),
    ([point(10, 10)], -2.0, CFG_CAL, "Z de déplacement"),
    ([point(10, 10, z_depot_mm=120.0)], 46.0, CFG_CAL, "Z de dépôt"),          # hors course Z
    ([cordon([(10, 10), (20, 10)], tensions=[3.0, 11.0])], 46.0, CFG_CAL, "tension"),
    ([cordon([(10, 10), (20, 10)], tensions=[3.0])], 46.0, CFG_CAL, "tension"),
    ([cordon([(10, 10)])], 46.0, CFG_CAL, "au moins 2 points"),
    ([cordon([(10, 10), (20, 10)], vitesse_mm_s=0.0)], 46.0, CFG_CAL, "vitesse"),
    ([cordon([(10, 10), (20, 10)], vitesse_mm_s=150.0)], 46.0, CFG_CAL, "vitesse"),
    ([point(10, 10, duree_s=0.0)], 46.0, CFG_CAL, "durée"),
    ([point(10, 10, duree_s=100.0)], 46.0, CFG_CAL, "durée"),
    ([point(10, 10, debit_v=-1.0)], 46.0, CFG_CAL, "débit"),
    ([point(10, 10), point(20, 20), point(305, 10)], 46.0, CFG_CAL, "élément 3"),   # hors course, 3e élément
])
def test_valider_projet_refuse(elements, z_dep, cfg, attendu):
    from services.trajectoire import valider_projet
    msg = valider_projet(elements, z_dep, cfg)
    assert msg is not None and attendu in msg, msg


def test_valider_projet_accepte_une_liste_valide():
    from services.trajectoire import valider_projet
    assert valider_projet([cordon([(10, 10), (100, 10)]), point(50, 50)], 46.0, CFG_CAL) is None


def _lancer(elements, j, robot=None, doseur=None, stop=None, sans_dosage=False, z_dep=46.0):
    from services.trajectoire import executer_projet
    ev = {"elements": [], "fin": 0, "erreurs": []}
    executer_projet(elements, z_dep, robot or FauxRobot(j), doseur or FauxDoseur(j), CFG_CAL,
                    on_element=lambda *a: ev["elements"].append(a), on_position=lambda x, y: None,
                    on_fin=lambda: ev.__setitem__("fin", ev["fin"] + 1), on_erreur=ev["erreurs"].append,
                    stop_event=stop or threading.Event(), sans_dosage=sans_dosage)
    return ev


def test_projet_ordre_z_de_deplacement_et_un_seul_retour():
    j = Journal()
    ev = _lancer([cordon([(10, 10), (100, 10)]), point(50, 50), cordon([(100, 60), (20, 60)])], j)
    assert ev["elements"] == [(0, 3, "cordon"), (1, 3, "point"), (2, 3, "cordon")]
    assert ev["fin"] == 1 and ev["erreurs"] == []
    assert j.index("deplacer_a(10,10,46,z_en_dernier=False)") < next(k for k, a in enumerate(j) if a.startswith("chemin(10,10->100,10"))
    # entre l'élément 1 et l'élément 2 : on remonte au Z de déplacement avant de se déplacer
    k1 = next(k for k, a in enumerate(j) if a.startswith("chemin(10,10->100,10"))
    k2 = j.index("deplacer_a(50,50,46,z_en_dernier=False)")
    assert k1 < k2
    k3 = j.index("deplacer_a(100,60,46,z_en_dernier=False)")
    assert k2 < k3 < next(k for k, a in enumerate(j) if a.startswith("chemin(100,60->20,60"))
    assert j.count("retour_origine") == 1 and j[-1] == "retour_origine"      # un seul retour, à la fin


def test_projet_reglages_de_l_element_sont_appliques_au_cordon():
    j = Journal()
    _lancer([cordon([(10, 10), (100, 10)], vitesse_mm_s=20.0, z_depot_mm=50.0)], j)
    assert any(a.startswith("chemin(10,10->100,10,z=50,v=20)") for a in j), j


def test_projet_a_blanc_ne_dose_jamais():
    j = Journal()
    ev = _lancer([cordon([(10, 10), (100, 10)]), point(50, 50)], j, sans_dosage=True)
    assert ev["fin"] == 1
    assert not any(a.startswith(("doser", "retraire", "regler_debit", "attendre_suckback")) for a in j)


def test_projet_invalide_ne_bouge_rien():
    j = Journal()
    ev = _lancer([point(10, 10), point(305, 10)], j)
    assert j == [] and ev["fin"] == 0 and len(ev["erreurs"]) == 1 and "élément 2" in ev["erreurs"][0]


def test_projet_arret_pendant_le_premier_element_pas_de_suite_pas_de_fin():
    j = Journal(); stop = threading.Event()
    ev = _lancer([cordon([(10, 10), (100, 10)]), point(50, 50)], j, robot=FauxRobot(j, arreter_pendant=True), stop=stop)
    assert ev["fin"] == 0 and len(ev["erreurs"]) == 1
    assert not any(a.startswith("deplacer_a(50,50") for a in j) and "retour_origine" not in j


def test_projet_erreur_robot_interrompt_et_coupe_le_doseur():
    j = Journal()
    ev = _lancer([cordon([(10, 10), (100, 10)]), point(50, 50)], j, robot=FauxRobot(j, arreter_pendant=RuntimeError("liaison perdue")))
    assert ev["fin"] == 0 and len(ev["erreurs"]) == 1 and "liaison perdue" in ev["erreurs"][0]
    assert "arret_urgence" in j and not any(a.startswith("deplacer_a(50,50") for a in j)


def test_projet_defaut_doseur_sur_un_point_interrompt_proprement():
    from services.doseur import DefautDoseur
    j = Journal()
    ev = _lancer([point(10, 10), point(50, 50)], j, doseur=FauxDoseur(j, erreur_doser=DefautDoseur("DI2 clignote")))
    assert ev["fin"] == 0 and len(ev["erreurs"]) == 1 and "DI2" in ev["erreurs"][0]
    assert "couper_dosage" in j and not any(a.startswith("deplacer_a(50,50") for a in j)


def test_executer_cordon_sans_retour_ni_fin_quand_demande():
    from services.trajectoire import executer_cordon
    j = Journal(); fins = []
    executer_cordon([(10.0, 10.0), (100.0, 10.0)], FauxRobot(j), FauxDoseur(j), CFG_CAL, lambda *a: None,
                    lambda: fins.append(1), lambda m: None, threading.Event(), retour_origine=False)
    assert fins == [] and "retour_origine" not in j


# ---------------------------------------------------------------- Tâche 3 : route POST /api/execution

class FauxRobotArme(FauxRobot):
    arme = True


@pytest.fixture
def route(monkeypatch):
    from fastapi.testclient import TestClient
    import api.trajectoire as mod
    import services.config as cfg_mod
    from api import auth
    import main
    monkeypatch.setattr(auth, "PIN", None)
    monkeypatch.setattr(cfg_mod, "read_config", lambda: dict(CFG_CAL))
    j = Journal(); evts = []
    mod._en_cours = False
    mod._robot, mod._doseur = FauxRobotArme(j), FauxDoseur(j)
    monkeypatch.setattr(mod, "_put_event", evts.append)
    yield TestClient(main.app), mod, j, evts
    mod._en_cours = False
    mod._robot = mod._doseur = None


def corps(elements=None, z=46.0, **kw):
    return {"elements": elements if elements is not None else [cordon([(10, 10), (100, 10)]), point(50, 50)],
            "z_deplacement_mm": z, **kw}


def test_route_execution_valide_lance_et_termine(route):
    client, mod, j, evts = route
    r = client.post("/api/execution", json=corps())
    assert r.status_code == 200 and r.json() == {"ok": True}
    types = [e["type"] for e in evts]
    assert types.count("element") == 2 and types[-1] == "fin"
    assert evts[0] == {"type": "element", "index": 0, "total": 2, "kind": "cordon"}
    assert mod._en_cours is False and j[-1] == "retour_origine"


def test_route_execution_a_blanc_ne_dose_pas(route):
    client, mod, j, evts = route
    assert client.post("/api/execution", json=corps(sans_dosage=True)).status_code == 200
    assert not any(a.startswith(("doser", "retraire")) for a in j) and evts[-1]["type"] == "fin"


def test_route_execution_422_corps_mal_forme(route):
    client, *_ = route
    assert client.post("/api/execution", json=corps([{"type": "point", "x": 1}])).status_code == 422
    assert client.post("/api/execution", json={"elements": []}).status_code == 422


def test_route_execution_422_refus_avec_message(route):
    client, mod, j, evts = route
    r = client.post("/api/execution", json=corps(z=60.0))
    assert r.status_code == 422 and "plus petit" in r.json()["detail"]
    r = client.post("/api/execution", json=corps([point(10, 10), point(305, 10)]))
    assert r.status_code == 422 and "élément 2" in r.json()["detail"]
    assert j == [] and mod._en_cours is False                       # rien n'a bougé, pas d'exécution « fantôme »


def test_route_execution_403_robot_non_arme(route):
    client, mod, j, _ = route
    mod._robot.arme = False
    assert client.post("/api/execution", json=corps()).status_code == 403
    assert j == []


def test_route_execution_409_si_deja_en_cours_et_503_sans_services(route):
    client, mod, j, _ = route
    mod._en_cours = True
    assert client.post("/api/execution", json=corps()).status_code == 409
    mod._en_cours = False
    mod._doseur = None
    assert client.post("/api/execution", json=corps()).status_code == 503


def test_route_trajectoire_409_pendant_une_execution(route):
    client, mod, *_ = route
    mod._en_cours = True
    assert client.post("/api/trajectoire", json={"points": [[0, 0], [10, 0]]}).status_code == 409


def test_evenements_emis_avant_toute_connexion_sse_sont_conserves(monkeypatch):
    """Première exécution depuis le démarrage du serveur : aucun client SSE n'est encore connecté (`_loop` vide),
    les événements (dont `fin`) ne doivent pas être perdus."""
    import asyncio
    import api.trajectoire as mod
    monkeypatch.setattr(mod, "_loop", None)
    monkeypatch.setattr(mod, "_queue", asyncio.Queue())
    mod._put_event({"type": "fin"})
    assert mod._queue.qsize() == 1
