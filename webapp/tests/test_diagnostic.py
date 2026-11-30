"""Tests des diagnostics de connexion (robot et doseur) en simulation."""
import itertools
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from fastapi import HTTPException

from api import diagnostic as api_diag
from api import doseur as api_doseur
from api import robot as api_robot
from services.diagnostic import diagnostiquer_doseur, diagnostiquer_robot
from services.doseur import ServiceDoseur
from services.robot import ServiceRobot


@pytest.fixture(autouse=True)
def _remise_a_zero():
    api_robot._service = None
    api_doseur._doseur = None
    yield
    api_robot._service = None
    api_doseur._doseur = None


def test_diagnostiquer_robot_sim_tout_ok():
    res = diagnostiquer_robot(ServiceRobot(sim=True))
    assert [r["id"] for r in res] == ["b0", "b1", "n0"]
    assert all(r["etat"] == "ok" for r in res)


def test_diagnostiquer_robot_echec_donne_aide_et_continue():
    service = ServiceRobot(sim=True)

    def boum():
        raise RuntimeError("timeout")
    service._robot.position = boum
    res = {r["id"]: r for r in diagnostiquer_robot(service)}
    assert res["n0"]["etat"] == "echec" and res["n0"]["aide"]
    assert res["b0"]["etat"] == "ok" and res["b1"]["etat"] == "ok"


def test_diagnostiquer_doseur_sim_tout_ok_et_ao5_a_zero():
    doseur = ServiceDoseur(sim=True)
    doseur.regler_debit(4.0)
    res = diagnostiquer_doseur(doseur)
    assert [r["id"] for r in res] == ["relais", "entrees", "defaut_di2", "ao"]
    assert all(r["etat"] == "ok" for r in res)
    assert doseur.ao.lire(ServiceDoseur.AO_DEBIT) == 0.0


def test_defaut_di2_detecte_clignotement():
    doseur = ServiceDoseur(sim=True)
    alterne = itertools.cycle([False, True])
    doseur.relay.entrees = lambda: [False, next(alterne)] + [False] * 6
    res = {r["id"]: r for r in diagnostiquer_doseur(doseur)}
    assert res["defaut_di2"]["etat"] == "echec" and "défaut" in res["defaut_di2"]["detail"].lower()


def test_route_diagnostic_503_sans_connexion():
    with pytest.raises(HTTPException) as e:
        api_diag.diagnostic_robot()
    assert e.value.status_code == 503
    with pytest.raises(HTTPException) as e:
        api_diag.diagnostic_doseur()
    assert e.value.status_code == 503


def test_route_diagnostic_robot_sim():
    api_robot._service = ServiceRobot(sim=True)
    rep = api_diag.diagnostic_robot()
    assert rep["ok"] is True and len(rep["resultats"]) == 3


def test_relais_muet_ne_repete_pas_la_meme_erreur_ni_ne_parle_de_fluide():
    from banc.modbus_rtu import ModbusError
    doseur = ServiceDoseur(sim=True)

    def muet():
        raise ModbusError("pas de réponse de l'adresse 1")
    doseur.relay.relais = muet
    res = {r["id"]: r for r in diagnostiquer_doseur(doseur)}
    assert res["relais"]["etat"] == "echec" and "A et B" in res["relais"]["aide"]
    assert res["entrees"]["etat"] == "non_teste" and res["defaut_di2"]["etat"] == "non_teste"
    assert "fluide" not in res["defaut_di2"]["aide"]


def test_di2_injoignable_donne_l_aide_de_liaison_et_non_celle_du_fluide():
    from banc.modbus_rtu import ModbusError
    doseur = ServiceDoseur(sim=True)

    def muet():
        raise ModbusError("pas de réponse de l'adresse 1")
    doseur.relay.entrees = muet                      # relais lisibles, mais DI illisibles
    res = {r["id"]: r for r in diagnostiquer_doseur(doseur)}
    assert res["defaut_di2"]["etat"] == "echec" and "fluide" not in res["defaut_di2"]["aide"]


def test_ports_masque_les_ports_internes_sauf_celui_utilise(monkeypatch):
    import types
    from api import doseur as api_doseur
    import serial.tools.list_ports as lp

    def faux(device, vid=None, hwid=""):
        return types.SimpleNamespace(device=device, description=device, vid=vid, hwid=hwid)
    monkeypatch.setattr(lp, "comports", lambda: [faux("COM3", 0x8087), faux("COM4", 0x8087), faux("COM5", 0x1A86),
                                                 faux("COM9", None, "BTHENUM_xyz")])
    assert [p["port"] for p in api_doseur.ports()["ports"]] == ["COM5"]
    assert [p["port"] for p in api_doseur.ports(tous=True)["ports"]] == ["COM3", "COM4", "COM5", "COM9"]
    monkeypatch.setattr(api_doseur, "_doseur", types.SimpleNamespace(port="COM3"))        # port utilisé : jamais caché
    assert "COM3" in [p["port"] for p in api_doseur.ports()["ports"]]
