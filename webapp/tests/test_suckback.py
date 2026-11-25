"""Règle de sécurité : aucun nouveau dosage tant que le suck-back du contrôleur n'est pas fini.

Règle du manuel eco-CONTROL EC200 2.0 (§8.3.2, via NotebookLM, non confirmée pour l'ancien plug'n'dose) :
attente minimale entre deux dosages = 150 ms + t_R, avec t_R = quantité de retour / vitesse de retour (réglage du contrôleur).
"""
import sys
import threading
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from services.doseur import MARGE_SUCKBACK_S, ServiceDoseur, SuckbackEnCours


def doseur_horloge(t_r_s=0.25):
    t = [0.0]
    d = ServiceDoseur(sim=True, suckback_t_r_s=t_r_s, horloge=lambda: t[0],
                      dormir=lambda s: t.__setitem__(0, t[0] + s))
    return d, t


def test_marge_en_dur_150_ms():
    assert MARGE_SUCKBACK_S == 0.150


def test_doser_refuse_pendant_le_suckback_puis_accepte():
    d, t = doseur_horloge()
    d.doser(0.6)                                   # le flash dure jusqu'à t = 0.6
    t[0] = 0.7                                     # fin de dosage + 0.1 s : suck-back en cours
    with pytest.raises(SuckbackEnCours, match="suck-back"):
        d.doser(0.6)
    t[0] = 0.6 + 0.150 + 0.25                      # 0.15 s de marge + t_R = 0.25 s
    d.doser(0.6)                                   # accepté


def test_renouveler_un_flash_en_cours_n_est_pas_un_nouveau_dosage():
    d, t = doseur_horloge()
    d.doser(0.6)
    t[0] = 0.25
    d.doser(0.6)                                   # renouvellement avant l'expiration : autorisé
    t[0] = 0.5
    d.doser(0.6)


def test_couper_dosage_demarre_le_suckback_tout_de_suite():
    d, t = doseur_horloge()
    d.doser(0.6)
    t[0] = 0.1
    d.couper_dosage()
    assert d.relay.relais()[ServiceDoseur.CH_DOSAGE - 1] is False
    t[0] = 0.3
    with pytest.raises(SuckbackEnCours):
        d.doser(0.6)
    t[0] = 0.1 + 0.150 + 0.25
    d.doser(0.6)


def test_arret_urgence_demarre_le_suckback():
    d, t = doseur_horloge()
    d.doser(0.6)
    t[0] = 0.1
    d.arret_urgence()
    t[0] = 0.2
    with pytest.raises(SuckbackEnCours):
        d.doser(0.6)


def test_premier_dosage_toujours_accepte():
    d, t = doseur_horloge()
    d.doser(0.6)


def test_attendre_suckback_attend_le_reste_puis_laisse_doser():
    d, t = doseur_horloge()
    d.doser(0.5)
    t[0] = 0.6
    d.attendre_suckback()                          # dort le temps restant (0.5 + 0.4 - 0.6 = 0.3 s)
    assert t[0] == pytest.approx(0.9)
    d.doser(0.5)


def test_attendre_suckback_refuse_une_attente_trop_longue():
    d, t = doseur_horloge(t_r_s=30.0)
    d.doser(0.5)
    t[0] = 0.6                                     # le flash est fini, suck-back de 30,15 s
    with pytest.raises(SuckbackEnCours):
        d.attendre_suckback(plafond_s=2.0)


def test_pilotage_manuel_refuse_le_dosage_sans_toucher_a_la_consigne():
    from services.manuel import ServiceManuel
    from services.robot import ServiceRobot
    d, t = doseur_horloge()
    m = ServiceManuel(ServiceRobot(sim=True), d)
    m.doseur_maintenu(6.0)
    m.doseur_relache()                             # fin de dosage : suck-back démarre
    with pytest.raises(SuckbackEnCours):
        m.doseur_maintenu(8.0)
    assert d.ao.lire(ServiceDoseur.AO_DEBIT) == 0.0   # la consigne n'a pas été modifiée
    m.arreter()


def test_cordon_attend_le_suckback_puis_coupe_via_le_service():
    from services.trajectoire import executer_cordon

    journal = []

    class Doseur:
        CH_DOSAGE = 1
        relay = None

        def attendre_suckback(self, plafond_s=5.0): journal.append("attendre")
        def regler_debit(self, v): pass
        def doser(self, duree): journal.append("doser")
        def couper_dosage(self): journal.append("couper")
        def arret_urgence(self): pass
        def retraire(self, duree): pass

    class Robot:
        def executer_chemin(self, points, z, v, cb, stop, au_depart=None, **kw):
            au_depart()

    cfg = {"z_depot_mm": 5.0, "vitesse_avance_mm_s": 50.0, "pre_dosage_s": 0.0,
           "limites": {"x_min": 0, "x_max": 400, "y_min": 0, "y_max": 400},
           "simplification_tolerance_mm": 0.1, "materiau": {"duree_retrait_s": 0.01, "pause_avant_retrait_s": 0.0}}
    executer_cordon([(0.0, 0.0), (50.0, 0.0)], Robot(), Doseur(), cfg, lambda *a: None, lambda: None,
                    lambda m: None, threading.Event())
    assert journal.index("attendre") < journal.index("doser")
    assert journal[-1] == "couper"


def test_route_doser_refuse_409_pendant_le_suckback_sans_changer_le_debit():
    from fastapi import HTTPException
    from api import doseur as api_doseur
    d, t = doseur_horloge()
    api_doseur._doseur = d
    try:
        api_doseur.doser(api_doseur.DosageParams(duree_s=0.5, debit_v=5.0))
        t[0] = 0.6
        d.regler_debit(0.0)
        with pytest.raises(HTTPException) as e:
            api_doseur.doser(api_doseur.DosageParams(duree_s=0.5, debit_v=7.0))
        assert e.value.status_code == 409 and "suck-back" in e.value.detail
        assert d.ao.lire(ServiceDoseur.AO_DEBIT) == 0.0
    finally:
        api_doseur._doseur = None


def test_connecter_utilise_le_t_r_de_la_config(monkeypatch):
    from api import doseur as api_doseur
    monkeypatch.setattr(api_doseur, "read_config", lambda: {"suckback_t_r_s": 0.4})
    api_doseur.connecter(api_doseur.ConnexionParams(sim=True))
    try:
        assert api_doseur._doseur.delai_suckback_s == pytest.approx(0.55)
    finally:
        api_doseur._doseur.fermer()
        api_doseur._doseur = None


def test_config_suckback_par_defaut_et_modifiable(tmp_path):
    from services.config import read_config
    assert read_config(tmp_path / "c.json")["suckback_t_r_s"] == 0.25
    from api.config import ConfigParams
    assert ConfigParams(suckback_t_r_s=0.4).suckback_t_r_s == 0.4
    with pytest.raises(Exception):
        ConfigParams(suckback_t_r_s=-1)
