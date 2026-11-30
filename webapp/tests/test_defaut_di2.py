"""Détection du défaut du plug'n'dose : DI2 (fil rose) clignote à 0,5 s -> arrêt de tout, dosage verrouillé.

Règle de banc-dosage/CLAUDE.md n°6 : lire DI2 toutes les 100-200 ms ; plusieurs changements d'état en ~1,5 s = défaut.
"""
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from services.defaut import DetecteurClignotement
from services.doseur import DefautDoseur, ServiceDoseur


def test_detecteur_signal_stable_ne_declenche_pas():
    d = DetecteurClignotement()
    assert not any(d.ajouter(i * 0.15, False) for i in range(40))
    d = DetecteurClignotement()
    assert not any(d.ajouter(i * 0.15, True) for i in range(40))


def test_detecteur_clignotement_a_0_5_s_declenche_en_moins_de_1_5_s():
    d = DetecteurClignotement()
    declenche_a = next((i * 0.15 for i in range(40) if d.ajouter(i * 0.15, int(i * 0.15 / 0.5) % 2 == 1)), None)
    assert declenche_a is not None and declenche_a <= 1.5


def test_detecteur_un_seul_changement_ne_declenche_pas():
    d = DetecteurClignotement()
    assert not any(d.ajouter(i * 0.15, i >= 5) for i in range(40))


def test_detecteur_oublie_les_changements_anciens():
    d = DetecteurClignotement()
    assert not d.ajouter(0.0, False)
    assert not d.ajouter(0.1, True)                # 1 changement
    for i in range(3, 20):
        d.ajouter(i * 0.15, True)                  # stable : le changement sort de la fenêtre de 1,5 s
    assert not d.ajouter(3.5, False)               # un seul nouveau changement : pas de défaut


# ------------------------------------------------------------------ surveillance branchée sur le doseur
def doseur_surveille(clignote):
    t = [0.0]
    d = ServiceDoseur(sim=True, suckback_t_r_s=0.0, horloge=lambda: t[0])
    d.relay.entrees = lambda: [False, bool(clignote[0] and int(t[0] / 0.5) % 2 == 1)] + [False] * 6
    appels = []
    d.demarrer_surveillance(on_defaut=appels.append, thread=False)
    return d, t, appels


def avancer(d, t, duree, pas=0.15):
    fin = t[0] + duree
    while t[0] < fin:
        t[0] = round(t[0] + pas, 3)
        d.surveillance.pas()


def test_defaut_coupe_tout_appelle_le_callback_et_verrouille_le_dosage():
    clignote = [False]
    d, t, appels = doseur_surveille(clignote)
    d.regler_debit(6.0)
    d.doser(5.0)
    assert d.relay.relais()[0] is True
    clignote[0] = True
    avancer(d, t, 2.0)
    assert d.defaut_actif and len(appels) == 1 and "DI2" in appels[0]
    assert d.relay.relais()[0] is False and d.ao.lire(ServiceDoseur.AO_DEBIT) == 0.0
    t[0] += 5.0
    with pytest.raises(DefautDoseur):
        d.doser(0.5)


def test_acquitter_refuse_tant_que_ca_clignote_puis_accepte():
    clignote = [True]
    d, t, appels = doseur_surveille(clignote)
    avancer(d, t, 2.0)
    assert d.defaut_actif
    with pytest.raises(RuntimeError, match="blinking"):
        d.acquitter_defaut()
    clignote[0] = False
    avancer(d, t, 2.5)
    d.acquitter_defaut()
    assert not d.defaut_actif
    d.doser(0.5)                                   # le dosage est de nouveau possible


def test_pilotage_manuel_refuse_le_dosage_en_defaut():
    from services.manuel import ServiceManuel
    from services.robot import ServiceRobot
    d, t, _ = doseur_surveille([True])
    avancer(d, t, 2.0)
    m = ServiceManuel(ServiceRobot(sim=True), d)
    with pytest.raises(DefautDoseur):
        m.doseur_maintenu(6.0)


def test_etat_et_routes_exposent_le_defaut():
    from fastapi import HTTPException
    from api import doseur as api_doseur
    clignote = [True]
    d, t, _ = doseur_surveille(clignote)
    api_doseur._doseur = d
    try:
        avancer(d, t, 2.0)
        assert api_doseur.etat()["defaut"] is True
        with pytest.raises(HTTPException) as e:
            api_doseur.acquitter()
        assert e.value.status_code == 409
        clignote[0] = False
        avancer(d, t, 2.5)
        assert api_doseur.acquitter()["ok"] is True
        assert api_doseur.etat()["defaut"] is False
    finally:
        api_doseur._doseur = None


def test_fermer_arrete_la_surveillance_en_thread():
    d = ServiceDoseur(sim=True)
    d.demarrer_surveillance(periode_s=0.01)
    assert d.surveillance.thread_vivant
    d.fermer()
    assert not d.surveillance.thread_vivant


def test_diagnostic_detecte_un_vrai_clignotement_a_0_5_s():
    from services.diagnostic import diagnostiquer_doseur
    d = ServiceDoseur(sim=True)
    d.relay.entrees = lambda: [False, int(time.monotonic() / 0.5) % 2 == 0] + [False] * 6
    res = {r["id"]: r for r in diagnostiquer_doseur(d)}
    assert res["defaut_di2"]["etat"] == "echec"
