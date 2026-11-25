"""Faux port série qui se comporte comme un Relay (D) sur le bus RS485.

Il décode les vraies trames Modbus (CRC compris) et répond comme le module :
le code de production est donc testé tel quel, sans matériel.
"""
from __future__ import annotations

import struct
import threading
import time

from .modbus_rtu import crc16, with_crc


class FauxRelayD:
    """Remplace `serial.Serial` : write() reçoit une trame, read() rend la réponse."""

    def __init__(self, adresse: int = 1, version: int = 200):
        self.adresse = adresse
        self.version = version
        self.relais = [False] * 8
        self.entrees = [False] * 8
        self.modes = [0] * 8
        self.timeout = 0.3
        self._tampon = bytearray()
        self._timers: list[threading.Timer] = []
        self._lock = threading.Lock()

    # ---------------------------------------------------------- API pyserial
    def write(self, trame: bytes) -> int:
        reponse = self._traiter(bytes(trame))
        if reponse:
            self._tampon.extend(reponse)
        return len(trame)

    def read(self, n: int) -> bytes:
        data = bytes(self._tampon[:n])
        del self._tampon[:n]
        return data

    def reset_input_buffer(self) -> None:
        self._tampon.clear()

    def flush(self) -> None:
        pass

    def close(self) -> None:
        for t in self._timers:
            t.cancel()

    # ---------------------------------------------------------- simulation
    def simuler_entree(self, ch: int, actif: bool) -> None:
        """Active / désactive une entrée DIx (1-8), comme un bouton réel."""
        i = ch - 1
        with self._lock:
            ancien = self.entrees[i]
            self.entrees[i] = actif
            mode = self.modes[i]
            if mode == 1:                       # liaison : relais = entrée
                self.relais[i] = actif
            elif mode == 2 and actif and not ancien:   # bascule sur appui
                self.relais[i] = not self.relais[i]
            elif mode == 3 and actif != ancien:        # front : chaque changement
                self.relais[i] = not self.relais[i]

    def _plus_tard(self, delai: float, i: int, valeur: bool) -> None:
        def action():
            with self._lock:
                self.relais[i] = valeur
        t = threading.Timer(delai, action)
        t.daemon = True
        t.start()
        self._timers.append(t)

    # ---------------------------------------------------------- protocole
    def _exception(self, fonction: int, code: int) -> bytes:
        return with_crc(bytes([self.adresse, fonction | 0x80, code]))

    @staticmethod
    def _bits(valeurs: list[bool], debut: int, nb: int) -> bytes:
        octets = bytearray((nb + 7) // 8)
        for k in range(nb):
            if valeurs[debut + k]:
                octets[k // 8] |= 1 << (k % 8)
        return bytes([len(octets)]) + bytes(octets)

    def _traiter(self, trame: bytes) -> bytes | None:
        if len(trame) < 4 or crc16(trame[:-2]) != struct.unpack("<H", trame[-2:])[0]:
            return None                         # trame corrompue : silence
        esclave, fonction = trame[0], trame[1]
        if esclave not in (self.adresse, 0):
            return None                         # pas pour nous
        adr, val = struct.unpack(">HH", trame[2:6])
        entete = bytes([self.adresse, fonction])

        with self._lock:
            if fonction in (0x01, 0x02):
                source = self.relais if fonction == 0x01 else self.entrees
                if adr + val > 8:
                    return self._exception(fonction, 2)
                return with_crc(entete + self._bits(source, adr, val))

            if fonction == 0x05:
                if adr == 0x00FF:
                    if val == 0x5500:
                        self.relais = [not r for r in self.relais]
                    elif val in (0xFF00, 0x0000):
                        self.relais = [val == 0xFF00] * 8
                    else:
                        return self._exception(fonction, 3)
                elif adr < 8:
                    if val == 0x5500:
                        self.relais[adr] = not self.relais[adr]
                    elif val in (0xFF00, 0x0000):
                        self.relais[adr] = val == 0xFF00
                    else:
                        return self._exception(fonction, 3)
                elif 0x0200 <= adr < 0x0208 or 0x0400 <= adr < 0x0408:
                    if not 1 <= val <= 0x7FFF:
                        return self._exception(fonction, 3)
                    i = adr & 0x07
                    allume = adr < 0x0400
                    self.relais[i] = allume
                    self._plus_tard(val / 10, i, not allume)
                else:
                    return self._exception(fonction, 2)
                return with_crc(trame[:-2])     # écho de la requête

            if fonction == 0x03:
                if 0x1000 <= adr and adr + val <= 0x1008:
                    regs = self.modes[adr - 0x1000: adr - 0x1000 + val]
                elif (adr, val) == (0x8000, 1):
                    regs = [self.version]
                elif (adr, val) == (0x4000, 1):
                    regs = [self.adresse]
                elif (adr, val) == (0x2000, 1):
                    regs = [0x0001]             # 9600 bauds, sans parité
                else:
                    return self._exception(fonction, 2)
                corps = struct.pack(f">{len(regs)}H", *regs)
                return with_crc(entete + bytes([len(corps)]) + corps)

            if fonction == 0x06:
                if 0x1000 <= adr < 0x1008 and val <= 3:
                    self.modes[adr - 0x1000] = val
                    return with_crc(trame[:-2])
                return self._exception(fonction, 2)

        return self._exception(fonction, 1)


class FauxJanome:
    """Remplace serial.Serial pour les tests sans robot réel.

    Décode les vraies trames RS232 Janome et répond comme le robot.
    """
    COURSE = {"x": 300.0, "y": 320.0, "z": 100.0}   # course annoncée par le manuel (à vérifier au banc)
    DELAI_GARDE_S = 0.15
    PAS_JOG_MM = 1.0

    def __init__(self):
        self.timeout = 2.0
        self._tampon = bytearray()
        self._position = {"x": 0.0, "y": 0.0, "z": 0.0, "r": 0.0}
        self._programme = 0
        self._servos_init = False
        self._en_marche = False
        # JOG (M4/M5/M6), hypothèses du simulateur : 1 mm par M5, course du JR3303N-BC, chien de garde 150 ms
        self.horloge = time.monotonic
        self.refuser_jog = False
        self._jog: dict | None = None

    # ---------------------------------------------------------- API pyserial
    def write(self, trame: bytes) -> int:
        reponse = self._traiter(trame)
        if reponse:
            self._tampon.extend(reponse)
        return len(trame)

    def read(self, n: int) -> bytes:
        data = bytes(self._tampon[:n])
        del self._tampon[:n]
        return data

    def reset_input_buffer(self) -> None:
        self._tampon.clear()

    def flush(self) -> None:
        pass

    def close(self) -> None:
        pass

    # ---------------------------------------------------------- simulation
    @staticmethod
    def _sum(corps: str) -> str:
        return format(sum(ord(c) for c in corps) & 0xFF, "02X")

    def _rep(self, cmd: str, sous_cmd: str, donnees: str = "") -> bytes:
        corps = cmd + sous_cmd + donnees
        return f"${corps}{self._sum(corps)}\r".encode("ascii")

    def _erreur(self, code: str) -> bytes:
        return self._rep("e", code)

    # ---------------------------------------------------------- protocole
    def _traiter(self, trame: bytes) -> bytes:
        try:
            texte = trame.decode("ascii").strip()
        except Exception:
            return self._erreur("0")
        if not texte.startswith("$") or len(texte) < 4:
            return self._erreur("0")
        avec_sum = texte[1:]
        corps = avec_sum[:-2]
        sum_recu = avec_sum[-2:].upper()
        if self._sum(corps) != sum_recu:
            return self._erreur("4")

        cmd = corps[0]
        sous_cmd = corps[1] if len(corps) > 1 else ""
        donnees = corps[2:] if len(corps) > 2 else ""

        if cmd == "B" and sous_cmd == "0":
            return self._rep("b", "0", "4A523333303300000100020000")

        if cmd == "B" and sous_cmd == "1":
            prog = f"{self._programme:04X}"
            etat = "00000029" if self._en_marche else "00000008"
            data = f"02000400{prog}{etat}{'0' * 16}"
            return self._rep("b", "1", data)

        if cmd == "N" and sous_cmd == "0":
            def enc(v: float) -> str:
                return format(round(v / 0.0005) & 0xFFFFFFFF, "08X")
            data = ("00000001"
                    + enc(self._position["x"])
                    + enc(self._position["y"])
                    + enc(self._position["z"])
                    + enc(self._position["r"])
                    + "00000000" * 2)
            return self._rep("n", "0", data)

        if cmd == "K" and sous_cmd == "1":
            return self._rep("k", "1", "1")

        if cmd == "K" and sous_cmd == "0":
            return self._rep("k", "0", "00000000")

        if cmd == "F" and sous_cmd in ("1", "2"):
            return self._rep("f", sous_cmd, "00000000")

        if cmd == "R" and sous_cmd == "0":
            self._servos_init = True
            return self._rep("R", "0") + self._rep("r", "0", "0000")

        if cmd == "R" and sous_cmd == "1":
            try:
                self._programme = int(donnees, 16)
            except ValueError:
                return self._erreur("2")
            return self._rep("r", "1", f"{self._programme:04X}")   # réponse unique

        if cmd == "R" and sous_cmd == "2":
            self._position = {"x": 0.0, "y": 0.0, "z": 0.0, "r": 0.0}
            return self._rep("R", "2") + self._rep("r", "2", "0000")

        if cmd == "R" and sous_cmd == "3":
            self._en_marche = True
            tempo = self._rep("R", "3")
            self._en_marche = False
            return tempo + self._rep("r", "3", "0000")

        if cmd == "R" and sous_cmd == "4":
            self._en_marche = False
            return self._rep("r", "4", "0000")

        if cmd == "M" and sous_cmd == "1":
            if len(donnees) >= 56:
                def dec(s: str) -> float:
                    v = int(s, 16)
                    if v >= 0x80000000:
                        v -= 0x100000000
                    return round(v * 0.0005, 4)
                self._position["x"] = dec(donnees[8:16])
                self._position["y"] = dec(donnees[16:24])
                self._position["z"] = dec(donnees[24:32])
                self._position["r"] = dec(donnees[32:40])
            return self._rep("M", "1") + self._rep("m", "1", "0000")

        if cmd == "M" and sous_cmd in ("2", "3"):
            # M2 : vitesse(4) + position(56) ; M3 : vitesse(4) + milieu(56) + vitesse(4) + fin(56)
            attendu = 60 if sous_cmd == "2" else 120
            if len(donnees) != attendu:
                return self._erreur("2")
            debut = 4 if sous_cmd == "2" else 64
            def dec(s: str) -> float:
                v = int(s, 16)
                if v >= 0x80000000:
                    v -= 0x100000000
                return round(v * 0.0005, 4)
            pos = donnees[debut:debut + 56]
            self._position.update(x=dec(pos[8:16]), y=dec(pos[16:24]), z=dec(pos[24:32]), r=dec(pos[32:40]))
            return self._rep("M", sous_cmd) + self._rep("m", sous_cmd, "0000")

        if cmd == "M" and sous_cmd == "7":
            # M7 : N(4) + (N-1) x [vitesse(4) + type(4) + position(56)]
            try:
                n = int(donnees[:4], 16)
            except ValueError:
                return self._erreur("2")
            if not 2 <= n <= 250 or len(donnees) != 4 + (n - 1) * 64:
                return self._erreur("2")
            bloc = donnees[4 + (n - 2) * 64: 4 + (n - 1) * 64]
            if bloc[4:8] != "0002":
                return self._rep("M", "7") + self._rep("m", "7", "FFFF")
            pos = bloc[8:]

            def dec(t: str) -> float:
                v = int(t, 16)
                return round((v - (1 << 32 if v >= 0x80000000 else 0)) * 0.0005, 4)
            self._position.update(x=dec(pos[8:16]), y=dec(pos[16:24]), z=dec(pos[24:32]), r=dec(pos[32:40]))
            return self._rep("M", "7") + self._rep("m", "7", "0000")

        if cmd == "M" and sous_cmd == "4":
            if len(donnees) != 64 or donnees[2:4] not in ("00", "01", "02") or donnees[4:6] not in ("00", "01"):
                return self._rep("m", "4", "FFFE")
            if self.refuser_jog:
                return self._rep("m", "4", "FFFF")
            self._jog = {"axe": "xyz"[int(donnees[2:4])], "sens": -1 if donnees[4:6] == "01" else 1,
                         "dernier": self.horloge()}
            return self._rep("m", "4", "0000")

        if cmd == "M" and sous_cmd == "5":
            if self._jog is None:
                return self._rep("m", "5", "FFFF")
            if self.horloge() - self._jog["dernier"] > self.DELAI_GARDE_S:
                self._jog = None                      # le robot s'est arrêté tout seul
                return self._rep("m", "5", "FFFF")
            axe = self._jog["axe"]
            cible = self._position[axe] + self._jog["sens"] * self.PAS_JOG_MM
            borne = min(max(cible, 0.0), self.COURSE[axe])
            self._position[axe] = round(borne, 4)
            self._jog["dernier"] = self.horloge()
            if borne != cible:                        # butée : arrêt, m6 non sollicité
                self._jog = None
                return self._rep("m", "6", "0000")
            return b""

        if cmd == "M" and sous_cmd == "6":
            etait_actif = self._jog is not None
            self._jog = None
            return self._rep("m", "6", "0000" if etait_actif else "FFFF")

        return self._erreur("2")


class FauxJanomeEthernet:
    """Bouchon socket pour tester `JanomeEthernet` sans matériel.

    Réutilise la logique métier de `FauxJanome` (même simulateur, même état interne),
    mais encode/décode avec la trame binaire Ethernet (longueur + 0x0303 + ASCII)
    au lieu de `$...SUM...CR`. Exposé via `_interne` pour les assertions de test.
    """

    def __init__(self):
        from .janome import analyser_trame
        from .janome_ethernet import construire_trame_eth
        self._analyser_trame = analyser_trame
        self._construire_trame_eth = construire_trame_eth
        self._interne = FauxJanome()
        self._tampon = bytearray()

    # ---------------------------------------------------------- API socket
    def settimeout(self, _) -> None:
        pass

    def sendall(self, data: bytes) -> None:
        longueur = struct.unpack(">I", data[:4])[0]
        corps = data[6:longueur]
        texte = corps.decode("ascii")
        trame_serie = f"${texte}{FauxJanome._sum(texte)}\r".encode("ascii")
        reponse_serie = self._interne._traiter(trame_serie)
        for segment in reponse_serie.split(b"\r"):
            if not segment:
                continue
            rep = self._analyser_trame(segment + b"\r")
            self._tampon.extend(
                self._construire_trame_eth(rep.cmd, rep.sous_cmd, rep.donnees)
            )

    def recv(self, n: int) -> bytes:
        data = bytes(self._tampon[:n])
        del self._tampon[:n]
        return data

    def close(self) -> None:
        self._interne.close()


class FauxAoB:
    """Remplace `serial.Serial` pour le module Analog Output 8CH (B)."""

    def __init__(self, adresse: int = 2, version: int = 210):
        self.adresse = adresse
        self.version = version
        self.sorties = [0] * 8      # valeurs en mV
        self.timeout = 0.3
        self._tampon = bytearray()

    # ---------------------------------------------------------- API pyserial
    def write(self, trame: bytes) -> int:
        reponse = self._traiter(bytes(trame))
        if reponse:
            self._tampon.extend(reponse)
        return len(trame)

    def read(self, n: int) -> bytes:
        data = bytes(self._tampon[:n])
        del self._tampon[:n]
        return data

    def reset_input_buffer(self) -> None:
        self._tampon.clear()

    def flush(self) -> None:
        pass

    def close(self) -> None:
        pass

    # ---------------------------------------------------------- protocole
    def _exception(self, fonction: int, code: int) -> bytes:
        return with_crc(bytes([self.adresse, fonction | 0x80, code]))

    def _traiter(self, trame: bytes) -> bytes | None:
        if len(trame) < 4 or crc16(trame[:-2]) != struct.unpack("<H", trame[-2:])[0]:
            return None
        esclave, fonction = trame[0], trame[1]
        if esclave not in (self.adresse, 0):
            return None
        adr, val = struct.unpack(">HH", trame[2:6])
        entete = bytes([self.adresse, fonction])

        if fonction == 0x03:
            if 0x0000 <= adr and adr + val <= 8:
                regs = self.sorties[adr: adr + val]
            elif (adr, val) == (0x8000, 1):
                regs = [self.version]
            elif (adr, val) == (0x4000, 1):
                regs = [self.adresse]
            else:
                return self._exception(fonction, 2)
            corps = struct.pack(f">{len(regs)}H", *regs)
            return with_crc(entete + bytes([len(corps)]) + corps)

        if fonction == 0x06:
            if 0x0000 <= adr < 8:
                if not 0 <= val <= 10_000:
                    return self._exception(fonction, 3)
                self.sorties[adr] = val
                return with_crc(trame[:-2])
            if adr == 0x4000 and 1 <= val <= 255:
                self.adresse = val
                return with_crc(trame[:-2])
            return self._exception(fonction, 2)

        return self._exception(fonction, 1)
