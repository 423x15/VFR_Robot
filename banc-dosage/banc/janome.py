"""Pilote RS232 du robot Janome JR3303N-BC.

Protocole : $ + CMD + SCMD + données (hex ASCII MAJ) + SUM (2 car.) + CR
SUM = somme ASCII de CMD..fin_données & 0xFF, en hex MAJ 2 chiffres.
Hôte → robot : MAJ. Robot → hôte : minuscules.

Commandes d'action (R0, R2, R3, M*) : réponse temporaire (écho MAJ) puis
réponse finale (minuscule) quand le mouvement est terminé.

Conditions pour R2/R3/M* : mode External Run, canal COM1, départ non inhibé.
Si résultat FFFF → vérifier avec statut().
"""
from __future__ import annotations

import threading
from dataclasses import dataclass

try:
    import serial
except ImportError:  # pragma: no cover
    serial = None


# ------------------------------------------------------------------ codes B1
# Disposition de la réponse B1 (données après "b1"), confirmée sur le robot réel :
#   mode(2) sous-mode(2) canal de départ(2) extension(2) programme(4) état(8) ...
# Observé : "02 00 04 00 0001 00000008" = Run, canal Ethernet, programme 1, standby.
MODES_B1 = {
    "00": "Teaching",
    "02": "Run (externe)",
    "04": "Test Run",
    "05": "Point Run",
    "06": "Admin",
}
CANAUX_B1 = {
    "00": "I/O-SYS",
    "04": "Ethernet",   # observé ; les autres valeurs (COM1…) non confirmées sur ce robot
}
# Codes d'état sur 8 car. Observés : 00000002 (attente init), 00000008 (standby).
# Les autres viennent de la documentation (NotebookLM / manuel), pas encore vus sur le robot.
ETATS_B1 = {
    "00000002": "attente init mécanique",
    "00000003": "init mécanique en cours",
    "00000008": "standby / prêt",
    "00000028": "arrêt temporaire",
    "00000029": "en mouvement",
    "00000068": "en mouvement, attente condition entrée",
    "00001100": "ARRÊT D'URGENCE",
}


def decoder_b1(d: str) -> dict:
    """Décode les données d'une réponse B1 (voir disposition ci-dessus)."""
    if len(d) < 20:
        return {"raw": d}
    return {
        "mode": d[0:2],
        "mode_nom": MODES_B1.get(d[0:2], d[0:2]),
        "canal": d[4:6],
        "canal_nom": CANAUX_B1.get(d[4:6], d[4:6]),
        "programme": int(d[8:12], 16),
        "code_etat": d[12:20],
        "etat_nom": ETATS_B1.get(d[12:20], d[12:20]),
        "raw": d,
    }


# ------------------------------------------------------------------ protocole
def _sum(corps: str) -> str:
    """Octet de poids faible de la somme ASCII de corps → 2 hex MAJ."""
    return format(sum(ord(c) for c in corps) & 0xFF, "02X")


def construire_trame(cmd: str, sous_cmd: str, donnees: str = "") -> bytes:
    """Construit la trame $CMD SCMD donnees SUM CR."""
    corps = cmd + sous_cmd + donnees
    return f"${corps}{_sum(corps)}\r".encode("ascii")


@dataclass
class ReponseJanome:
    cmd: str
    sous_cmd: str
    donnees: str
    ok: bool


def analyser_trame(raw: bytes) -> ReponseJanome:
    """Décode une trame reçue du robot. Lève ValueError si malformée."""
    try:
        texte = raw.decode("ascii").strip()
    except (UnicodeDecodeError, AttributeError) as exc:
        raise ValueError(f"trame non ASCII : {raw!r}") from exc
    if not texte.startswith("$") or len(texte) < 4:
        raise ValueError(f"trame invalide : {texte!r}")
    avec_sum = texte[1:]
    corps = avec_sum[:-2]
    sum_recu = avec_sum[-2:].upper()
    return ReponseJanome(
        cmd=corps[0],
        sous_cmd=corps[1] if len(corps) > 1 else "",
        donnees=corps[2:] if len(corps) > 2 else "",
        ok=_sum(corps) == sum_recu,
    )


# ------------------------------------------------------------------ pilote
class JanomeError(Exception):
    """Erreur de communication ou réponse d'erreur du robot."""


class Janome:
    """Connexion RS232 au robot Janome JR3303N-BC.

    `ser` permet d'injecter un FauxJanome pour les tests sans matériel.
    """

    def __init__(self, port: str | None = None, vitesse: int = 9600,
                 rtscts: bool = False, timeout: float = 2.0,
                 ser=None, verbose: bool = False):
        if ser is None:
            if serial is None:
                raise ImportError("pyserial manquant : pip install pyserial")
            ser = serial.Serial(port, baudrate=vitesse, bytesize=8,
                                parity="N", stopbits=1,
                                timeout=timeout, rtscts=rtscts)
        self._ser = ser
        self._lock = threading.Lock()
        self.verbose = verbose
        self.mouvements_autorises = False

    def close(self) -> None:
        self._ser.close()

    # ------------------------------------------------------------------ bas niveau
    def _envoyer(self, cmd: str, sous_cmd: str, donnees: str = "") -> None:
        trame = construire_trame(cmd, sous_cmd, donnees)
        if self.verbose:
            print(f"  TX {trame!r}")
        self._ser.reset_input_buffer()
        self._ser.write(trame)
        self._ser.flush()

    def _lire_trame(self) -> ReponseJanome:
        """Lit jusqu'au CR suivant et analyse la trame."""
        buf = bytearray()
        while True:
            b = self._ser.read(1)
            if not b:
                raise JanomeError(
                    "timeout : pas de réponse (câble TxD/RxD ? mode Run ? canal COM1 ?)"
                )
            buf.extend(b)
            if b == b"\r":
                break
        raw = bytes(buf)
        if self.verbose:
            print(f"  RX {raw!r}")
        rep = analyser_trame(raw)
        if not rep.ok:
            raise JanomeError(f"SUM invalide dans la réponse : {raw!r}")
        if rep.cmd == "e":
            CODES_E = {
                "0": "erreur de liaison (parité, débordement)",
                "1": "timeout inter-caractère (> 2 s entre deux octets)",
                "2": "commande inconnue — différence modèle JR2000N / JR3303N ?",
                "4": "SUM incorrect dans notre trame",
            }
            desc = CODES_E.get(rep.sous_cmd, f"code {rep.sous_cmd}")
            raise JanomeError(f"erreur robot e{rep.sous_cmd} : {desc}")
        return rep

    def _requete(self, cmd: str, sous_cmd: str, donnees: str = "") -> ReponseJanome:
        """Envoie et attend la réponse directe (commandes de lecture)."""
        with self._lock:
            self._envoyer(cmd, sous_cmd, donnees)
            return self._lire_trame()

    def _action(self, cmd: str, sous_cmd: str, donnees: str = "",
                timeout_action: float = 60.0) -> ReponseJanome:
        """Envoie une commande d'action : attend réponse tempo puis finale."""
        with self._lock:
            self._envoyer(cmd, sous_cmd, donnees)
            rep_tempo = self._lire_trame()
            if rep_tempo.cmd.upper() != cmd:
                raise JanomeError(
                    f"réponse temporaire inattendue : {rep_tempo.cmd!r} (attendu {cmd!r})"
                )
            ancien = self._ser.timeout
            self._ser.timeout = timeout_action
            try:
                rep_finale = self._lire_trame()
            finally:
                self._ser.timeout = ancien
        if rep_finale.donnees.upper().startswith("FFFF"):
            raise JanomeError(
                "robot a retourné FFFF : vérifier mode External Run, "
                "canal COM1, départ non inhibé (commande statut ?)"
            )
        return rep_finale

    # ------------------------------------------------------------------ lecture
    def info(self) -> dict:
        """B0 : infos matériel et version logiciel."""
        rep = self._requete("B", "0")
        return {"raw": rep.donnees}

    def statut(self) -> dict:
        """B1 : état du robot (mode, canal, programme, code d'état)."""
        return decoder_b1(self._requete("B", "1").donnees)

    def position(self) -> dict:
        """N0 : position courante des axes en mm."""
        rep = self._requete("N", "0")
        d = rep.donnees
        if len(d) < 56:
            return {"raw": d}

        def decode(s: str) -> float:
            v = int(s, 16)
            if v >= 0x80000000:
                v -= 0x100000000
            return round(v * 0.0005, 4)

        return {
            "x_mm": decode(d[8:16]),
            "y_mm": decode(d[16:24]),
            "z_mm": decode(d[24:32]),
            "r_deg": decode(d[32:40]),
            "raw": d,
        }

    def lire_entree(self, type_es: int, numero: int) -> bool:
        """K1 : lit une E/S par type et numéro. True = ON (état 0)."""
        # largeurs 4 + 8 hex selon CLAUDE.md (à confirmer sur vrai matériel)
        donnees = f"{type_es:04X}{numero:08X}"
        rep = self._requete("K", "1", donnees)
        return rep.donnees.startswith("0")

    def lire_es(self, type_es: int) -> str:
        """K0 : lit toutes les E/S d'un type donné (hex brut)."""
        rep = self._requete("K", "0", f"{type_es:04X}")
        return rep.donnees

    def lire_erreur_systeme(self) -> str:
        """F1 : code de la dernière erreur système."""
        return self._requete("F", "1").donnees

    def lire_erreur_cycle(self) -> str:
        """F2 : code de la dernière erreur de cycle."""
        return self._requete("F", "2").donnees

    def brut(self, commande: str) -> str:
        """Commande brute, liste blanche lecture seule uniquement."""
        LISTE_BLANCHE = {"B0", "B1", "N0", "N1", "N2", "K0", "K1", "F1", "F2"}
        cle = commande[:2].upper()
        if cle not in LISTE_BLANCHE:
            raise JanomeError(
                f"commande '{cle}' refusée (liste blanche : {sorted(LISTE_BLANCHE)})"
            )
        donnees = commande[2:].upper() if len(commande) > 2 else ""
        rep = self._requete(commande[0].upper(), commande[1].upper(), donnees)
        return rep.donnees

    # ------------------------------------------------------------------ actions armées
    def _verif_arme(self) -> None:
        if not self.mouvements_autorises:
            raise JanomeError(
                "action refusée : taper « armer » dans la console d'abord "
                "(robot dégagé, main sur l'arrêt d'urgence)"
            )

    def servos_on(self) -> None:
        """R0 : initialisation mécanique (prise d'origine de tous les axes)."""
        self._verif_arme()
        self._action("R", "0", timeout_action=120.0)

    def changer_programme(self, numero: int) -> None:
        """R1 : sélectionner le programme numéro."""
        self._verif_arme()
        rep = self._requete("R", "1", f"{numero:04X}")   # réponse unique, sans tempo
        if rep.donnees.upper() != f"{numero:04X}":
            raise JanomeError(f"R1 : programme {numero} non confirmé (réponse {rep.donnees!r})")

    def retour_home(self) -> None:
        """R2 : retour à la position de travail de référence (Work Home)."""
        self._verif_arme()
        self._action("R", "2", timeout_action=120.0)

    def demarrer(self) -> None:
        """R3 : démarrer le programme en cours (bloque jusqu'à la fin)."""
        self._verif_arme()
        self._action("R", "3", timeout_action=300.0)

    def arret_temporaire(self) -> None:
        """R4 : arrêt temporaire. Toujours autorisé."""
        self._requete("R", "4")

    def aller_a(self, x_mm: float, y_mm: float, z_mm: float,
                r_deg: float = 0.0) -> None:
        """M1 : mouvement PTP vers (x, y, z) mm, r degrés (bloque jusqu'à l'arrivée)."""
        self._verif_arme()

        def encode(val: float) -> str:
            return format(round(val / 0.0005) & 0xFFFFFFFF, "08X")

        donnees = (
            "00000001"      # système coordonnées Righty
            + encode(x_mm)
            + encode(y_mm)
            + encode(z_mm)
            + encode(r_deg)
            + "00000000"    # MT1
            + "00000000"    # MT2
        )
        self._action("M", "1", donnees, timeout_action=120.0)
