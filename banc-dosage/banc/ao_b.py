"""Pilote du module Waveshare Modbus RTU Analog Output 8CH (B) : 8 sorties 0-10 V.

Registres (wiki Waveshare — À CONFIRMER avant usage sur le vrai module) :
    0x0000-0x0007  sorties AO1-AO8     FC03 lecture / FC06 écriture (valeur en mV, 0-10000)
    0x4000         adresse Modbus      FC03 / FC06
    0x8000         version logicielle  FC03 (valeur / 100)

Adresse Modbus par défaut en sortie d'usine : 1. Régler à 2 avant de connecter
au même bus que le Relay (D).
"""
from __future__ import annotations

from .modbus_rtu import ModbusRTU


class AoB:
    NB_VOIES = 8
    MV_MAX = 10_000

    def __init__(self, bus: ModbusRTU, adresse: int = 2):
        self.bus = bus
        self.adresse = adresse

    def _voie(self, ch: int) -> int:
        if not 1 <= ch <= self.NB_VOIES:
            raise ValueError(f"invalid channel {ch} (1 to {self.NB_VOIES})")
        return ch - 1

    @staticmethod
    def _tension_en_mv(tension_v: float) -> int:
        mv = round(tension_v * 1000)
        if not 0 <= mv <= AoB.MV_MAX:
            raise ValueError(f"voltage out of range (0 to 10 V): {tension_v} V")
        return mv

    # ------------------------------------------------------------------ lecture
    def lire(self, ch: int) -> float:
        """Lit la consigne de la voie ch (V)."""
        mv = self.bus.read_holding_registers(self.adresse, self._voie(ch), 1)[0]
        return mv / 1000

    def lire_tout(self) -> list[float]:
        """Lit les 8 consignes (V)."""
        regs = self.bus.read_holding_registers(self.adresse, 0x0000, self.NB_VOIES)
        return [mv / 1000 for mv in regs]

    def version(self) -> str:
        v = self.bus.read_holding_registers(self.adresse, 0x8000, 1)[0]
        return f"V{v / 100:.2f}"

    # ------------------------------------------------------------------ commande
    def ecrire(self, ch: int, tension_v: float) -> None:
        """Fixe la sortie AO ch à tension_v (0.0 à 10.0 V)."""
        self.bus.write_single_register(self.adresse, self._voie(ch),
                                       self._tension_en_mv(tension_v))

    def tout_a_zero(self) -> None:
        """Met toutes les sorties à 0 V (sécurité)."""
        for ch in range(1, self.NB_VOIES + 1):
            self.bus.write_single_register(self.adresse, self._voie(ch), 0)
