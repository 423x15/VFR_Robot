"""Tests du pilote Relay (D) contre le simulateur (aucun matériel requis)."""
import time

import pytest

from banc import ModbusError, ModbusRTU, RelayD
from banc.modbus_rtu import crc16, with_crc
from banc.simulation import FauxRelayD


@pytest.fixture
def faux():
    f = FauxRelayD(adresse=1)
    yield f
    f.close()


@pytest.fixture
def relay(faux):
    return RelayD(ModbusRTU(ser=faux), adresse=1)


def test_crc_trames_du_wiki():
    # Trames d'exemple publiées par Waveshare
    assert with_crc(bytes.fromhex("01050000FF00")).hex() == "01050000ff008c3a"
    assert with_crc(bytes.fromhex("010100000008")).hex() == "0101000000083dcc"
    assert with_crc(bytes.fromhex("010200000008")).hex() == "01020000000879cc"
    assert with_crc(bytes.fromhex("010502000007")).hex() == "0105020000078db0"
    assert with_crc(bytes.fromhex("010610000001")).hex() == "0106100000014cca"
    assert crc16(bytes.fromhex("01050000FF008C3A")) == 0


def test_allumer_eteindre(relay):
    relay.allumer(1)
    assert relay.relais() == [True] + [False] * 7
    relay.eteindre(1)
    assert relay.relais() == [False] * 8


def test_bascule_et_tout(relay):
    relay.basculer(3)
    assert relay.relais()[2] is True
    relay.tout_allumer()
    assert all(relay.relais())
    relay.tout_eteindre()
    assert not any(relay.relais())


def test_flash_on_se_coupe_seul(relay):
    relay.flash_on(2, 0.2)
    assert relay.relais()[1] is True
    time.sleep(0.4)
    assert relay.relais()[1] is False


def test_entrees(relay, faux):
    faux.simuler_entree(1, True)
    faux.simuler_entree(8, True)
    assert relay.entrees() == [True] + [False] * 6 + [True]


def test_mode_liaison(relay, faux):
    relay.regler_mode(1, "liaison")
    assert relay.modes()[0] == "liaison"
    faux.simuler_entree(1, True)
    assert relay.relais()[0] is True
    faux.simuler_entree(1, False)
    assert relay.relais()[0] is False


def test_version(relay):
    assert relay.version() == "V2.00"


def test_voie_invalide(relay):
    with pytest.raises(ValueError):
        relay.allumer(9)


def test_mauvaise_adresse_pas_de_reponse(faux):
    autre = RelayD(ModbusRTU(ser=faux), adresse=2)
    with pytest.raises(ModbusError, match="pas de réponse"):
        autre.relais()


# ------------------------------------------------------------------ verrouillage dosage / retrait (CH1 / CH2)
from banc.relay_d import InterlockRelais


@pytest.fixture
def relay_verrouille(faux):
    return RelayD(ModbusRTU(ser=faux), adresse=1, exclusifs=((1, 2),))


def test_interlock_refuse_de_fermer_ch2_si_ch1_ferme(relay_verrouille, faux):
    relay_verrouille.allumer(1)
    with pytest.raises(InterlockRelais, match="voie 1"):
        relay_verrouille.allumer(2)
    assert faux.relais[1] is False
    relay_verrouille.eteindre(1)
    relay_verrouille.allumer(2)                       # CH1 ouvert : permis
    assert faux.relais[1] is True


def test_interlock_vaut_dans_les_deux_sens_et_pour_les_flashs(relay_verrouille, faux):
    relay_verrouille.flash_on(2, 1.0)
    with pytest.raises(InterlockRelais):
        relay_verrouille.flash_on(1, 0.5)
    assert faux.relais[0] is False
    relay_verrouille.eteindre(2)
    relay_verrouille.flash_on(1, 0.5)
    with pytest.raises(InterlockRelais):
        relay_verrouille.allumer(2)


def test_interlock_refuse_tout_allumer_bascule_et_flash_off_sur_une_paire(relay_verrouille, faux):
    with pytest.raises(InterlockRelais):
        relay_verrouille.tout_allumer()
    relay_verrouille.allumer(1)
    with pytest.raises(InterlockRelais):
        relay_verrouille.basculer(2)
    with pytest.raises(InterlockRelais):
        relay_verrouille.flash_off(1, 0.5)            # il refermerait CH1 plus tard, sans contrôle
    assert faux.relais[1] is False


def test_interlock_laisse_libres_les_autres_voies_et_les_ouvertures(relay_verrouille, faux):
    relay_verrouille.allumer(1)
    relay_verrouille.allumer(5)                       # hors paire
    relay_verrouille.eteindre(2)                      # ouvrir est toujours permis
    relay_verrouille.tout_eteindre()
    assert not any(faux.relais)


def test_sans_exclusifs_le_pilote_reste_generique(relay, faux):
    relay.allumer(1)
    relay.allumer(2)
    assert faux.relais[0] and faux.relais[1]
