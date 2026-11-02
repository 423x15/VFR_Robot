"""Tests du pilote AoB contre le simulateur (aucun matériel requis)."""
import pytest

from banc import AoB, ModbusError, ModbusRTU
from banc.simulation import FauxAoB


@pytest.fixture
def faux():
    f = FauxAoB(adresse=2)
    yield f
    f.close()


@pytest.fixture
def ao(faux):
    return AoB(ModbusRTU(ser=faux), adresse=2)


def test_ecrire_lire(ao):
    ao.ecrire(1, 5.0)
    assert ao.lire(1) == 5.0


def test_ecrire_lire_tout(ao):
    ao.ecrire(1, 1.0)
    ao.ecrire(8, 10.0)
    vals = ao.lire_tout()
    assert vals[0] == 1.0
    assert vals[7] == 10.0
    assert all(v == 0.0 for v in vals[1:7])


def test_tout_a_zero(ao):
    ao.ecrire(3, 7.5)
    ao.tout_a_zero()
    assert ao.lire_tout() == [0.0] * 8


def test_tension_hors_plage(ao):
    with pytest.raises(ValueError):
        ao.ecrire(1, 10.001)
    with pytest.raises(ValueError):
        ao.ecrire(1, -0.001)


def test_voie_invalide(ao):
    with pytest.raises(ValueError):
        ao.ecrire(9, 5.0)
    with pytest.raises(ValueError):
        ao.ecrire(0, 5.0)


def test_version(ao):
    assert ao.version() == "V2.10"


def test_mauvaise_adresse_pas_de_reponse(faux):
    autre = AoB(ModbusRTU(ser=faux), adresse=3)
    with pytest.raises(ModbusError, match="pas de réponse"):
        autre.lire(1)
