"""Service doseur — wrapping des pilotes banc-dosage pour la webapp.

Gère une instance unique du bus Modbus et des deux pilotes (RelayD + AoB).
Toutes les règles de sécurité de banc-dosage/CLAUDE.md s'appliquent ici.
"""
from __future__ import annotations

from banc.modbus_rtu import ModbusRTU
from banc.relay_d import RelayD
from banc.ao_b import AoB
from banc.simulation import FauxRelayD, FauxAoB


class ServiceDoseur:
    CH_DOSAGE = 1
    CH_RETRAIT = 2
    AO_DEBIT = 5          # consigne de débit sur la voie AO5 : c'est elle qui fait tourner le doseur (confirmé au banc)

    def __init__(self, port: str | None = None, adresse_relay: int = 1,
                 adresse_ao: int = 2, sim: bool = False):
        if sim:
            bus_relay = ModbusRTU(ser=FauxRelayD(adresse_relay))
            bus_ao   = ModbusRTU(ser=FauxAoB(adresse_ao))
        else:
            if port is None:
                raise ValueError("port requis en mode matériel réel")
            bus_relay = bus_ao = ModbusRTU(port)

        self._bus_relay = bus_relay
        self._bus_ao    = bus_ao
        self.relay = RelayD(bus_relay, adresse=adresse_relay)
        self.ao    = AoB(bus_ao,   adresse=adresse_ao)

    def etat(self) -> dict:
        return {
            "relais": self.relay.relais(),
            "entrees": self.relay.entrees(),
            "ao_debit_v": self.ao.lire(self.AO_DEBIT),
        }

    def regler_debit(self, tension_v: float) -> None:
        self.ao.ecrire(self.AO_DEBIT, tension_v)

    def doser(self, duree_s: float) -> None:
        self.relay.flash_on(self.CH_DOSAGE, duree_s)

    def retraire(self, duree_s: float) -> None:
        self.relay.flash_on(self.CH_RETRAIT, duree_s)

    def arret_urgence(self) -> None:
        self.relay.tout_eteindre()
        self.ao.tout_a_zero()

    def fermer(self) -> None:
        self.arret_urgence()
        self._bus_relay.close()
        if self._bus_ao is not self._bus_relay:
            self._bus_ao.close()
