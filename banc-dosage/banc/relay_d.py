"""Pilote du module Waveshare Modbus RTU Relay (D) : 8 relais + 8 entrées.

Registres (wiki Waveshare, protocole V2) :
    0x0000-0x0007  relais CH1-CH8      FC01 lecture / FC05 écriture
                   0xFF00 = ON, 0x0000 = OFF, 0x5500 = bascule
    0x00FF         tous les relais     FC05
    0x0200-0x0207  flash ON  (valeur x 100 ms, max 0x7FFF)  FC05
    0x0400-0x0407  flash OFF (valeur x 100 ms, max 0x7FFF)  FC05
    0x0000-0x0007  entrées DI1-DI8     FC02
    0x1000-0x1007  mode de commande CH1-CH8   FC03 / FC06
                   0 normal, 1 liaison, 2 bascule, 3 front
    0x2000         paramètres UART     FC03 / FC06
    0x4000         adresse Modbus      FC03 / FC06
    0x8000         version logicielle  FC03 (valeur / 100)
"""
from __future__ import annotations

from .modbus_rtu import ModbusRTU

ON, OFF, BASCULE = 0xFF00, 0x0000, 0x5500
MODES = {0: "normal", 1: "liaison", 2: "bascule", 3: "front"}
MODES_PAR_NOM = {v: k for k, v in MODES.items()}


class RelayD:
    NB_VOIES = 8

    def __init__(self, bus: ModbusRTU, adresse: int = 1):
        self.bus = bus
        self.adresse = adresse

    # ------------------------------------------------------------------ outils
    def _voie(self, ch: int) -> int:
        """Convertit un numéro de voie 1-8 en index 0-7."""
        if not 1 <= ch <= self.NB_VOIES:
            raise ValueError(f"voie {ch} invalide (1 à {self.NB_VOIES})")
        return ch - 1

    @staticmethod
    def _duree_en_dixiemes(duree_s: float) -> int:
        dixiemes = round(duree_s * 10)
        if not 1 <= dixiemes <= 0x7FFF:
            raise ValueError("durée entre 0,1 s et 3276,7 s")
        return dixiemes

    # ------------------------------------------------------------------ lecture
    def relais(self) -> list[bool]:
        """État des 8 relais (True = fermé)."""
        return self.bus.read_coils(self.adresse, 0x0000, self.NB_VOIES)

    def entrees(self) -> list[bool]:
        """État des 8 entrées (True = signal présent)."""
        return self.bus.read_discrete_inputs(self.adresse, 0x0000, self.NB_VOIES)

    def modes(self) -> list[str]:
        regs = self.bus.read_holding_registers(self.adresse, 0x1000, self.NB_VOIES)
        return [MODES.get(r, f"inconnu ({r})") for r in regs]

    def version(self) -> str:
        v = self.bus.read_holding_registers(self.adresse, 0x8000, 1)[0]
        return f"V{v / 100:.2f}"

    # ------------------------------------------------------------------ commande
    def allumer(self, ch: int) -> None:
        self.bus.write_single_coil(self.adresse, self._voie(ch), ON)

    def eteindre(self, ch: int) -> None:
        self.bus.write_single_coil(self.adresse, self._voie(ch), OFF)

    def basculer(self, ch: int) -> None:
        self.bus.write_single_coil(self.adresse, self._voie(ch), BASCULE)

    def tout_eteindre(self) -> None:
        self.bus.write_single_coil(self.adresse, 0x00FF, OFF)

    def tout_allumer(self) -> None:
        self.bus.write_single_coil(self.adresse, 0x00FF, ON)

    def flash_on(self, ch: int, duree_s: float) -> None:
        """Ferme le relais puis le rouvre seul après `duree_s`.

        La temporisation est gérée par le module : le relais se rouvre même si
        le PC plante. C'est la commande à utiliser pour le dosage.
        """
        self.bus.write_single_coil(self.adresse, 0x0200 + self._voie(ch),
                                   self._duree_en_dixiemes(duree_s))

    def flash_off(self, ch: int, duree_s: float) -> None:
        """Ouvre le relais puis le referme seul après `duree_s`."""
        self.bus.write_single_coil(self.adresse, 0x0400 + self._voie(ch),
                                   self._duree_en_dixiemes(duree_s))

    def regler_mode(self, ch: int, mode: str) -> None:
        if mode not in MODES_PAR_NOM:
            raise ValueError(f"mode inconnu : {mode} ({', '.join(MODES_PAR_NOM)})")
        self.bus.write_single_register(self.adresse, 0x1000 + self._voie(ch),
                                       MODES_PAR_NOM[mode])
