"""Exécution multi-éléments (plan 4) : points de dosage, liste d'éléments, route. Robot et doseur factices ou simulés."""
import sys
import threading
import time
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

    def deplacer_a(self, x, y, z, vitesse_mm_s, z_en_dernier, stop_event=None):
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
    return {"type": "point", "x": x, "y": y, "duree_s": 0.1, "debit_v": 3.0, "z_depot_mm": 56.0, **kw}


@pytest.mark.parametrize("elements, z_dep, cfg, attendu", [
    ([], 46.0, CFG_CAL, "nothing to run"),
    ([point(10, 10)], 46.0, CFG, "calibr"),                                    # plateau non calibré : refusé
    ([point(10, 10)], 56.0, CFG_CAL, "smaller"),                            # Z de déplacement = Z de dépôt
    ([point(10, 10)], 60.0, CFG_CAL, "smaller"),
    ([point(10, 10)], -2.0, CFG_CAL, "travel Z"),
    ([point(10, 10, z_depot_mm=120.0)], 46.0, CFG_CAL, "dispense Z"),          # hors course Z
    ([cordon([(10, 10), (20, 10)], tensions=[3.0, 11.0])], 46.0, CFG_CAL, "voltage"),
    ([cordon([(10, 10), (20, 10)], tensions=[3.0])], 46.0, CFG_CAL, "voltage"),
    ([cordon([(10, 10)])], 46.0, CFG_CAL, "at least 2 points"),
    ([cordon([(10, 10), (20, 10)], vitesse_mm_s=0.0)], 46.0, CFG_CAL, "speed"),
    ([cordon([(10, 10), (20, 10)], vitesse_mm_s=150.0)], 46.0, CFG_CAL, "speed"),
    ([point(10, 10, duree_s=0.0)], 46.0, CFG_CAL, "duration"),
    ([point(10, 10, duree_s=0.05)], 46.0, CFG_CAL, "duration"),                   # le relais travaille au dixième : 0,05 s → 0 → erreur en plein tracé
    ([point(10, 10, duree_s=100.0)], 46.0, CFG_CAL, "duration"),
    ([point(10, 10, debit_v=-1.0)], 46.0, CFG_CAL, "flow"),
    ([point(10, 10), point(20, 20), point(305, 10)], 46.0, CFG_CAL, "element 3"),   # hors course, 3e élément
    ([cordon([(10, 10), (20, 10)], z_mm=[50.0])], 46.0, CFG_CAL, "one per point"),          # Z par point : longueur différente
    ([cordon([(10, 10), (20, 10)], z_mm=[50.0, float("nan")])], 46.0, CFG_CAL, "Z"),
    ([cordon([(10, 10), (20, 10)], z_mm=[50.0, 120.0])], 46.0, CFG_CAL, "out of range"),    # hors course Z
    ([point(10, 10), cordon([(10, 10), (20, 10)], z_mm=[50.0, 46.0])], 46.0, CFG_CAL, "element 2"),   # = Z de déplacement : refusé
    ([cordon([(10, 10), (20, 10)], z_mm=[50.0, 40.0])], 46.0, CFG_CAL, "smaller"),                    # plus haut que le Z de déplacement
])
def test_valider_projet_refuse(elements, z_dep, cfg, attendu):
    from services.trajectoire import valider_projet
    msg = valider_projet(elements, z_dep, cfg)
    assert msg is not None and attendu in msg, msg


def test_valider_projet_accepte_un_cordon_a_z_variable():
    from services.trajectoire import valider_projet
    assert valider_projet([cordon([(10, 10), (50, 10), (100, 10)], z_mm=[50.0, 56.0, 70.0])], 46.0, CFG_CAL) is None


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
    assert j == [] and ev["fin"] == 0 and len(ev["erreurs"]) == 1 and "element 2" in ev["erreurs"][0]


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
    def aller_au_dessus(self, x, y, z, vitesse_mm_s):
        self.j.append(f"aller_au_dessus({x:g},{y:g},{z:g})")

    arme = True
    code_etat = "00000008"
    occupe_message = None

    def verifier_pret_a_tracer(self):
        if not self.arme:
            raise PermissionError("robot non armé : armer d'abord")
        if self.occupe_message:
            raise RuntimeError(self.occupe_message)
        if self.code_etat != "00000008":
            raise RuntimeError("robot not in standby — send it back to the start first")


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
    assert r.status_code == 422 and "smaller" in r.json()["detail"]
    r = client.post("/api/execution", json=corps([point(10, 10), point(305, 10)]))
    assert r.status_code == 422 and "element 2" in r.json()["detail"]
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


def test_evenements_emis_avant_toute_connexion_sse_sont_conserves(monkeypatch):
    """Première exécution depuis le démarrage du serveur : aucun client SSE n'est encore connecté (`_loop` vide),
    les événements (dont `fin`) ne doivent pas être perdus."""
    import asyncio
    import api.trajectoire as mod
    monkeypatch.setattr(mod, "_loop", None)
    monkeypatch.setattr(mod, "_queue", asyncio.Queue())
    mod._put_event({"type": "fin"})
    assert mod._queue.qsize() == 1


# ---------------------------------------------------------------- Passe de corrections (revue Opus)

def test_apres_arret_le_dosage_et_le_debit_ne_repartent_pas_meme_si_le_robot_tarde(monkeypatch):
    """C1 : R4 répond ~6 s après ARRÊT ; pendant ce temps le fil des flashs renouvelait le dosage (CH1 refermé) et le suivi
    de position réécrivait le débit. Après l'arrêt : plus aucun doser / regler_debit."""
    import services.trajectoire as traj
    monkeypatch.setattr(traj, "RENOUVELLEMENT_FLASH_S", 0.02)
    j = Journal(); stop = threading.Event(); parti = threading.Event(); liberer = threading.Event()

    class RobotLent(FauxRobot):
        def executer_chemin(self, points, z_mm, v, callback, stop_event, au_depart=None, **kw):
            au_depart(); parti.set(); liberer.wait(3.0)
            kw["progression"](100.0, 10.0)               # la position estimée continue d'arriver après l'arrêt
            if kw.get("arret_dosage"):
                kw["arret_dosage"]()

    th = threading.Thread(target=traj.executer_cordon, args=([(10.0, 10.0), (100.0, 10.0)], RobotLent(j), FauxDoseur(j), CFG_CAL,
                          lambda *a: None, lambda: None, lambda m: None, stop),
                          kwargs={"tensions": [2.0, 8.0], "retour_origine": False})
    th.start()
    assert parti.wait(2.0)
    stop.set(); time.sleep(0.1)
    apres = len(j)
    time.sleep(0.2); liberer.set(); th.join(3.0)
    nouveaux = [a for a in j[apres:] if a.startswith(("doser", "regler_debit"))]
    assert nouveaux == [], nouveaux


def _robot_sim_avec_ligne_a(effet_premier_appel=None):
    from services.robot import ServiceRobot
    r = ServiceRobot(sim=True)
    appels = []

    def faux_ligne_a(x, y, z, v):
        appels.append((x, y, z))
        if len(appels) == 1 and effet_premier_appel:
            effet_premier_appel(r)

    r._robot.ligne_a = faux_ligne_a
    return r, appels


def test_deplacer_a_ne_lance_pas_la_2e_branche_apres_un_arret():
    """C2 : ARRÊT pendant la montée ; la branche XY partait quand même (pointe qui traîne à mi-hauteur)."""
    stop = threading.Event()
    r, appels = _robot_sim_avec_ligne_a(lambda _: stop.set())
    r.deplacer_a(10.0, 20.0, 5.0, 30.0, z_en_dernier=False, stop_event=stop)
    assert len(appels) == 1


def test_deplacer_a_leve_si_le_robot_a_ete_interrompu_sans_stop_event():
    r, appels = _robot_sim_avec_ligne_a(lambda rob: setattr(rob._robot, "derniere_action_interrompue", True))
    with pytest.raises(RuntimeError, match="interrupted"):
        r.deplacer_a(10.0, 20.0, 5.0, 30.0, z_en_dernier=False)
    assert len(appels) == 1


def test_deplacer_a_fait_les_deux_branches_normalement():
    r, appels = _robot_sim_avec_ligne_a()
    r.deplacer_a(10.0, 20.0, 5.0, 30.0, z_en_dernier=False, stop_event=threading.Event())
    assert appels == [(0.0, 0.0, 5.0), (10.0, 20.0, 5.0)]


def test_route_execution_409_robot_pas_pret_pause_ou_occupe(route):
    client, mod, j, _ = route
    mod._robot.code_etat = "00000028"                       # pause après R4
    r = client.post("/api/execution", json=corps())
    assert r.status_code == 409 and "back to the start" in r.json()["detail"]
    mod._robot.code_etat = "00000008"
    mod._robot.occupe_message = "une action robot est déjà en cours"      # « ↩ 0/0/0 », JOG, init…
    assert client.post("/api/execution", json=corps()).status_code == 409
    assert j == []


def test_route_execution_409_tant_que_le_fil_precedent_n_a_pas_fini_apres_arret(route):
    """C3 : /api/stop remet _en_cours à False tout de suite, mais l'ancien fil peut tourner ~8 s (R4) : pas de nouveau lancement."""
    client, mod, j, _ = route
    mod._en_cours = False
    mod._fil_actif.set()
    try:
        r = client.post("/api/execution", json=corps())
        assert r.status_code == 409 and "stop" in r.json()["detail"].lower()
        assert j == []
    finally:
        mod._fil_actif.clear()


def test_route_execution_libere_le_fil_actif_a_la_fin(route):
    client, mod, j, _ = route
    assert client.post("/api/execution", json=corps()).status_code == 200
    assert not mod._fil_actif.is_set() and mod._en_cours is False


def test_un_ancien_fil_ne_touche_plus_l_etat_d_une_nouvelle_execution(route):
    """C3 : l'ancien fil finissait par remettre _en_cours à False et pousser « erreur » dans la file de la NOUVELLE exécution."""
    client, mod, j, evts = route
    mod._jeton += 5                                          # une autre exécution est devenue la courante
    mod._en_cours = True
    mod._executer_projet_en_fond([point(10, 10)], 46.0, False, dict(CFG_CAL), mod._jeton - 1, threading.Event())
    assert mod._en_cours is True and evts == []
    mod._en_cours = False


def test_robot_refuse_une_commande_manuelle_pendant_un_trace():
    """I1 : JOG, pas à pas, retour à l'origine, init… refusés pendant une exécution (autre onglet, iPad)."""
    from services.robot import ServiceRobot
    r = ServiceRobot(sim=True)
    r.trace_en_cours = lambda: True
    with pytest.raises(RuntimeError, match="path"):
        r.retour_origine()
    with pytest.raises(RuntimeError, match="path"):
        r.jog_demarrer("X", 1, 0)


def test_robot_verifier_pret_a_tracer_standby_en_simulation():
    from services.robot import ServiceRobot
    r = ServiceRobot(sim=True)
    r.verifier_pret_a_tracer()                               # simulé : armé et en standby


def test_etat_expose_cordon_actif(route):
    client, mod, *_ = route
    assert client.get("/api/etat").json()["cordon_actif"] is False
    mod._fil_actif.set()
    try:
        assert client.get("/api/etat").json()["cordon_actif"] is True
    finally:
        mod._fil_actif.clear()


class FauxRobotZ(FauxRobot):
    """Enregistre le Z reçu par executer_chemin (nombre ou liste) et le drapeau sans_arcs."""
    def executer_chemin(self, points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None, **kw):
        self.j.append(("chemin", list(z_mm) if isinstance(z_mm, (list, tuple)) else z_mm, kw.get("sans_arcs", False), len(points)))


def test_projet_cordon_a_z_variable_transmet_un_z_par_point_et_interdit_les_arcs():
    j = Journal()
    ev = _lancer([cordon([(10, 10), (50, 10), (100, 10)], z_mm=[50.0, 60.0, 70.0])], j, robot=FauxRobotZ(j))
    assert ev["erreurs"] == [] and ev["fin"] == 1
    _, z, sans_arcs, n = next(a for a in j if isinstance(a, tuple))
    assert sans_arcs is True and isinstance(z, list) and len(z) == n
    assert z[0] == pytest.approx(50.0) and z[-1] == pytest.approx(70.0) and z == sorted(z)


def test_projet_cordon_sans_z_mm_garde_le_z_constant_sans_arcs_interdits():
    j = Journal()
    _lancer([cordon([(10, 10), (100, 10)])], j, robot=FauxRobotZ(j))
    _, z, sans_arcs, _ = next(a for a in j if isinstance(a, tuple))
    assert z == 56.0 and sans_arcs is False


# ---------------------------------------------------------------- « aller au-dessus » d'un point (Go here)

def test_route_aller_a_envoie_le_robot_au_dessus_a_z_de_deplacement(route):
    client, mod, j, _ = route
    r = client.post("/api/aller-a", json={"u": 50.0, "v": 60.0, "z_deplacement_mm": 12.0})
    assert r.status_code == 200 and r.json() == {"ok": True}
    assert j == ["aller_au_dessus(50,60,12)"]


def test_route_aller_a_refuse_sans_bouger(route):
    client, mod, j, _ = route
    mod._robot.arme = False
    assert client.post("/api/aller-a", json={"u": 50.0, "v": 60.0, "z_deplacement_mm": 12.0}).status_code == 403
    mod._robot.arme = True
    mod._robot.occupe_message = "a robot action is already in progress"
    assert client.post("/api/aller-a", json={"u": 50.0, "v": 60.0, "z_deplacement_mm": 12.0}).status_code == 409
    mod._robot.occupe_message = None
    r = client.post("/api/aller-a", json={"u": 500.0, "v": 60.0, "z_deplacement_mm": 12.0})        # hors plateau
    assert r.status_code == 422 and "outside" in r.json()["detail"]
    r = client.post("/api/aller-a", json={"u": 50.0, "v": 60.0, "z_deplacement_mm": 500.0})        # Z hors course
    assert r.status_code == 422 and "travel Z" in r.json()["detail"]
    assert j == []


def test_route_aller_a_503_sans_robot_et_422_non_calibre(route, monkeypatch):
    import services.config as cfg_mod
    client, mod, j, _ = route
    monkeypatch.setattr(cfg_mod, "read_config", lambda: {**CFG_CAL, "calibration": None})
    r = client.post("/api/aller-a", json={"u": 50.0, "v": 60.0, "z_deplacement_mm": 12.0})
    assert r.status_code == 422 and "calibr" in r.json()["detail"]
    mod._robot = None
    assert client.post("/api/aller-a", json={"u": 50.0, "v": 60.0}).status_code == 503
    assert j == []


# ---------------------------------------------------------------- Remplissage (2026-12-08) : passes exactes, numéro de la forme

class RobotQuiNote(FauxRobot):
    def __init__(self, journal):
        super().__init__(journal)
        self.recus = []

    def executer_chemin(self, points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None, **kw):
        self.recus.append((list(points), kw.get("tolerance_arc_mm")))
        return super().executer_chemin(points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=au_depart, **kw)


ZIGZAG = [(10.0, 10.0), (20.0, 10.0), (20.5, 10.2), (20.8, 10.6), (21.0, 11.0), (20.8, 11.4), (20.5, 11.8), (20.0, 12.0), (10.0, 12.0)]


def test_cordon_chemin_exact_est_execute_tel_quel_avec_un_decoupage_fin():
    j = Journal()
    robot = RobotQuiNote(j)
    ev = _lancer([cordon(ZIGZAG, chemin_exact=True)], j, robot=robot)
    assert ev["erreurs"] == []
    points, tolerance = robot.recus[0]
    assert [tuple(map(float, p)) for p in points] == ZIGZAG          # ni ré-échantillonné ni lissé
    assert tolerance == pytest.approx(0.1)


def test_cordon_ordinaire_reste_reechantillonne():
    j = Journal()
    robot = RobotQuiNote(j)
    _lancer([cordon(ZIGZAG)], j, robot=robot)
    assert len(robot.recus[0][0]) != len(ZIGZAG)


def test_messages_citent_le_numero_de_la_forme():
    from services.trajectoire import valider_projet, numero_de
    msg = valider_projet([cordon([(10, 10), (20, 10)], numero=3), cordon([(30, 10), (40, 10)], numero=3, z_depot_mm=120.0)], 46.0, CFG_CAL)
    assert msg.startswith("element 3: "), msg
    assert numero_de({"numero": 7}, 2) == 7 and numero_de({}, 2) == 2


def test_hauteurs_message_cite_le_numero_de_la_forme():
    from services.hauteurs import vers_absolu
    cfg = {**CFG_CAL, "calibration": {**CFG_CAL["calibration"], "plan_z": {"z0": 70.0, "gu": 0.0, "gv": 0.0}}}
    elements = [{"type": "cordon", "points": [(10, 10), (20, 10)], "tensions": [3.0, 3.0], "vitesse_mm_s": 50.0,
                 "hauteur_mm": 30.0, "numero": 4}]
    with pytest.raises(ValueError, match=r"^element 4: "):
        vers_absolu(elements, 20.0, 0.0, cfg)


def test_modele_execution_accepte_chemin_exact_et_numero():
    from api.trajectoire import ExecutionBody
    b = ExecutionBody(elements=[{"type": "cordon", "points": [[0, 0], [1, 0]], "tensions": [3, 3], "vitesse_mm_s": 20,
                                 "hauteur_mm": 1, "chemin_exact": True, "numero": 2},
                                {"type": "point", "x": 1, "y": 1, "duree_s": 0.5, "debit_v": 3, "hauteur_mm": 1, "numero": 3}],
                      hauteur_deplacement_mm=10)
    d = [e.model_dump(exclude_none=True) for e in b.elements]
    assert d[0]["chemin_exact"] is True and d[0]["numero"] == 2 and d[1]["numero"] == 3
