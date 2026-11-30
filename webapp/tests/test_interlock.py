"""Verrouillage dosage (CH1) / retrait (CH2) au niveau du service doseur, et pause minimale avant le retrait."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from banc.relay_d import InterlockRelais
from services.doseur import PAUSE_MIN_RETRAIT_S, ServiceDoseur


def doseur_horloge():
    t = [0.0]
    d = ServiceDoseur(sim=True, suckback_t_r_s=0.0, horloge=lambda: t[0],
                      dormir=lambda s: t.__setitem__(0, t[0] + s))
    return d, t


def test_pause_minimale_70_ms_en_dur():
    assert PAUSE_MIN_RETRAIT_S == 0.07


def test_le_service_cable_le_verrou_sur_ch1_ch2():
    d, _ = doseur_horloge()
    d.relay.allumer(ServiceDoseur.CH_DOSAGE)
    with pytest.raises(InterlockRelais):
        d.relay.allumer(ServiceDoseur.CH_RETRAIT)       # même en appelant le relais directement


def test_retrait_refuse_pendant_le_dosage():
    d, t = doseur_horloge()
    d.doser(5.0)
    with pytest.raises(InterlockRelais, match="channel 1"):
        d.retraire(0.1)
    assert d.relay.relais()[ServiceDoseur.CH_RETRAIT - 1] is False


def test_retrait_apres_dosage_attend_la_pause_minimale():
    d, t = doseur_horloge()
    d.doser(0.6)
    t[0] = 0.1
    d.couper_dosage()                                    # fin de dosage à t = 0.1
    d.retraire(0.1)                                      # trop tôt : le service attend le reste de la pause
    assert t[0] == pytest.approx(0.1 + PAUSE_MIN_RETRAIT_S)
    assert d.relay.relais()[ServiceDoseur.CH_RETRAIT - 1] is True


def test_retrait_sans_dosage_recent_n_attend_pas():
    d, t = doseur_horloge()
    d.retraire(0.1)
    assert t[0] == 0.0


def test_dosage_refuse_pendant_le_retrait():
    d, t = doseur_horloge()
    d.retraire(1.0)
    with pytest.raises(InterlockRelais, match="channel 2"):
        d.doser(0.5)
    assert d.relay.relais()[ServiceDoseur.CH_DOSAGE - 1] is False


def test_routes_retraire_et_cycle_repondent_409_sur_interlock():
    from fastapi import HTTPException
    from api import doseur as api_doseur
    d, t = doseur_horloge()
    api_doseur._doseur = d
    try:
        d.doser(5.0)
        with pytest.raises(HTTPException) as e:
            api_doseur.retraire(api_doseur.DosageParams(duree_s=0.1))
        assert e.value.status_code == 409 and "channel 1" in e.value.detail
    finally:
        api_doseur._doseur = None


def test_pilotage_manuel_retrait_refuse_pendant_le_dosage_du_relais():
    from services.manuel import ServiceManuel
    from services.robot import ServiceRobot
    d, t = doseur_horloge()
    m = ServiceManuel(ServiceRobot(sim=True), d)
    d.doser(5.0)                                         # dosage lancé hors du pilotage manuel
    with pytest.raises(InterlockRelais):
        m.retrait()
