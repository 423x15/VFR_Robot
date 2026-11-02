"""Client Modbus RTU minimal au-dessus de pyserial.

Écrit à la main (plutôt que minimalmodbus) parce que le Relay (D) utilise des
valeurs non standard en fonction 05 : 0x5500 (bascule) et des durées pour les
commandes flash. Ici on maîtrise chaque octet envoyé.
"""
from __future__ import annotations

import struct
import threading
import time

try:
    import serial  # pyserial
except ImportError:  # pragma: no cover
    serial = None


class ModbusError(Exception):
    """Erreur de communication ou réponse d'exception d'un esclave Modbus."""


EXCEPTIONS = {
    1: "fonction non supportée",
    2: "adresse de registre invalide",
    3: "valeur invalide",
    4: "défaut de l'appareil",
}


def crc16(data: bytes) -> int:
    """CRC Modbus (polynôme 0xA001, init 0xFFFF)."""
    crc = 0xFFFF
    for b in data:
        crc ^= b
        for _ in range(8):
            crc = (crc >> 1) ^ 0xA001 if crc & 1 else crc >> 1
    return crc


def with_crc(frame: bytes) -> bytes:
    """Ajoute le CRC (octet de poids faible en premier)."""
    return frame + struct.pack("<H", crc16(frame))


class ModbusRTU:
    """Bus RS485 partagé par plusieurs esclaves (Relay, AO…).

    `ser` permet d'injecter un faux port série (simulation, tests).
    """

    def __init__(self, port: str | None = None, baudrate: int = 9600,
                 timeout: float = 0.3, ser=None, verbose: bool = False):
        if ser is None:
            if serial is None:
                raise ImportError("pyserial manquant : pip install pyserial")
            ser = serial.Serial(port, baudrate=baudrate, bytesize=8,
                                parity="N", stopbits=1, timeout=timeout)
        self.ser = ser
        self.verbose = verbose
        self._lock = threading.Lock()
        # Silence de 3,5 caractères entre deux trames (11 bits par caractère)
        self._gap = max(0.002, 3.5 * 11 / baudrate)

    def close(self) -> None:
        self.ser.close()

    # ------------------------------------------------------------------ bas niveau
    def _read_exact(self, n: int) -> bytes:
        data = self.ser.read(n)
        if len(data) < n:
            raise ModbusError("réponse incomplète (parasites, vitesse ou câblage A/B ?)")
        return data

    def request(self, slave: int, function: int, payload: bytes) -> bytes:
        """Envoie une trame et renvoie la réponse sans CRC."""
        frame = with_crc(bytes([slave, function]) + payload)
        with self._lock:
            self.ser.reset_input_buffer()
            self.ser.write(frame)
            self.ser.flush()
            if self.verbose:
                print("  TX", frame.hex(" ").upper())

            head = self.ser.read(2)
            if len(head) < 2:
                raise ModbusError(
                    f"pas de réponse de l'adresse {slave} "
                    "(alimentation du module, A/B inversés, adresse ou vitesse ?)")
            if head[1] == function | 0x80:
                rest = self._read_exact(3)
            elif head[1] != function:
                raise ModbusError(f"code fonction inattendu : {head[1]:#04x}")
            elif function in (0x01, 0x02, 0x03, 0x04):
                count = self._read_exact(1)
                rest = count + self._read_exact(count[0] + 2)
            else:  # 05, 06, 0F, 10 : réponse de 8 octets
                rest = self._read_exact(6)
            time.sleep(self._gap)

        resp = head + rest
        if self.verbose:
            print("  RX", resp.hex(" ").upper())
        if crc16(resp[:-2]) != struct.unpack("<H", resp[-2:])[0]:
            raise ModbusError("CRC invalide dans la réponse (parasites sur le bus ?)")
        if resp[0] != slave:
            raise ModbusError(f"réponse d'une autre adresse ({resp[0]})")
        if resp[1] & 0x80:
            code = resp[2]
            raise ModbusError(f"exception Modbus {code} : {EXCEPTIONS.get(code, 'inconnue')}")
        return resp[:-2]

    # ------------------------------------------------------------------ fonctions
    def _read_bits(self, slave: int, function: int, address: int, count: int) -> list[bool]:
        resp = self.request(slave, function, struct.pack(">HH", address, count))
        data = resp[3:]
        return [bool(data[i // 8] >> (i % 8) & 1) for i in range(count)]

    def read_coils(self, slave: int, address: int, count: int) -> list[bool]:
        """Fonction 01 : état des sorties (relais)."""
        return self._read_bits(slave, 0x01, address, count)

    def read_discrete_inputs(self, slave: int, address: int, count: int) -> list[bool]:
        """Fonction 02 : état des entrées."""
        return self._read_bits(slave, 0x02, address, count)

    def read_holding_registers(self, slave: int, address: int, count: int) -> list[int]:
        """Fonction 03 : lecture de registres 16 bits."""
        resp = self.request(slave, 0x03, struct.pack(">HH", address, count))
        return list(struct.unpack(f">{count}H", resp[3:3 + 2 * count]))

    def write_single_coil(self, slave: int, address: int, value: int) -> None:
        """Fonction 05 avec valeur brute (0xFF00, 0x0000, 0x5500, durée…)."""
        self.request(slave, 0x05, struct.pack(">HH", address, value))

    def write_single_register(self, slave: int, address: int, value: int) -> None:
        """Fonction 06 : écriture d'un registre 16 bits."""
        self.request(slave, 0x06, struct.pack(">HH", address, value))
