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
