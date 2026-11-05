"""Pilote Ethernet (LAN) du robot Janome JR3303N-BC.

Protocole confirmé sur matériel réel (2026-11, robot JR3303N-BC, IP 192.168.200.180) :
même jeu de commandes ASCII que le COM1 (cmd + sous_cmd + données, host en MAJ, robot
en minuscules, réponse tempo puis finale pour les actions), mais encadrement différent :
pas de `$` / SUM / CR. À la place : 4 octets de longueur (big-endian, compte la trame
entière y compris ces 4 octets) + 2 octets identifiant fixe `0x03 0x03` + les données ASCII.

Pré-requis robot (vérifiés sur matériel) :
- Mode **External Run** (touche MODE sur le pendant).
- Administration > Administration Settings Mode > **Start Channel = Ethernet**.
Sans ces deux réglages, le robot ne répond à rien (pas même au ping) côté IP.

Port TCP **10031** = contrôle externe (celui qu'on utilise). Port **10030** = réservé au
logiciel officiel Janome (JR C-Points II) : ne jamais s'y connecter depuis ce code.

Mêmes règles de sécurité que le COM1 (voir CLAUDE.md) : aucune action sans armement
explicite (`mouvements_autorises = True`), `arret_temporaire` toujours permis.
"""
from __future__ import annotations

import socket
import struct
import threading

from .janome import JanomeError, ReponseJanome

IDENTIFIANT = b"\x03\x03"
TAILLE_ENTETE = 4 + len(IDENTIFIANT)  # longueur (4o) + identifiant (2o)

PORT_CONTROLE = 10031
PORT_LOGICIEL_OFFICIEL = 10030  # JR C-Points II : ne jamais s'y connecter


# ------------------------------------------------------------------ protocole
def construire_trame_eth(cmd: str, sous_cmd: str, donnees: str = "") -> bytes:
    """Construit la trame longueur(4o BE) + 0x0303 + ASCII. Longueur = trame entière."""
    corps = (cmd + sous_cmd + donnees).encode("ascii")
    longueur_totale = TAILLE_ENTETE + len(corps)
    return struct.pack(">I", longueur_totale) + IDENTIFIANT + corps


def analyser_trame_eth(raw: bytes) -> ReponseJanome:
    """Décode une trame complète (longueur+identifiant+corps) déjà reçue en entier.

    Pas de SUM dans ce protocole : `ok` vaut True si la trame est bien formée
    (identifiant correct, longueur cohérente avec les octets reçus).
    """
    if len(raw) < TAILLE_ENTETE:
        raise ValueError(f"trame trop courte : {raw!r}")
    longueur = struct.unpack(">I", raw[:4])[0]
    identifiant = raw[4:6]
    if identifiant != IDENTIFIANT:
        raise ValueError(f"identifiant inattendu : {identifiant!r} (attendu {IDENTIFIANT!r})")
    corps = raw[TAILLE_ENTETE:longueur]
    if not corps:
        raise ValueError(f"corps vide dans la trame : {raw!r}")
    try:
        texte = corps.decode("ascii")
    except UnicodeDecodeError as exc:
        raise ValueError(f"corps non ASCII : {corps!r}") from exc
    return ReponseJanome(
        cmd=texte[0],
        sous_cmd=texte[1] if len(texte) > 1 else "",
        donnees=texte[2:] if len(texte) > 2 else "",
        ok=True,
    )


CODES_E = {
    "0": "erreur de liaison",
    "1": "délai dépassé ou séquence invalide (R0 pas envoyé ? Start Channel ≠ Ethernet ?)",
    "2": "commande inconnue ou champ de données mal formé",
    "4": "erreur de longueur/format de la trame",
}


# ------------------------------------------------------------------ pilote
class JanomeEthernet:
    """Connexion TCP (port 10031) au robot Janome JR3303N-BC.

    Même interface publique que `Janome` (banc.janome, transport COM1), pour que le
    code appelant (console, séquenceur) puisse utiliser l'un ou l'autre.

    `sock` permet d'injecter un bouchon (FauxJanomeEthernet) pour les tests sans robot.
    """

    def __init__(self, ip: str | None = None, port: int = PORT_CONTROLE,
                 timeout: float = 2.0, sock=None, verbose: bool = False):
        if port == PORT_LOGICIEL_OFFICIEL:
            raise ValueError(
                f"port {PORT_LOGICIEL_OFFICIEL} réservé au logiciel officiel Janome "
                "(JR C-Points II) : ne pas s'y connecter depuis ce code"
            )
        if sock is None:
            if ip is None:
                raise ValueError("indiquez ip=... (ou sock=... pour les tests)")
            sock = socket.create_connection((ip, port), timeout=timeout)
            sock.settimeout(timeout)
        self._sock = sock
        self._timeout = timeout
        self._lock = threading.Lock()
        self.verbose = verbose
        self.mouvements_autorises = False

    def close(self) -> None:
        self._sock.close()

    # ------------------------------------------------------------------ bas niveau
    def _envoyer(self, cmd: str, sous_cmd: str, donnees: str = "") -> None:
        trame = construire_trame_eth(cmd, sous_cmd, donnees)
        if self.verbose:
            print(f"  TX {trame!r}")
        self._sock.sendall(trame)

    def _recv_exact(self, n: int) -> bytes:
        buf = bytearray()
        while len(buf) < n:
            morceau = self._sock.recv(n - len(buf))
            if not morceau:
                raise JanomeError(
                    "connexion fermée par le robot (câble ? port 10031 ? "
                    "mode External Run et Start Channel=Ethernet actifs ?)"
                )
            buf.extend(morceau)
        return bytes(buf)

    def _lire_trame(self) -> ReponseJanome:
        """Lit une trame complète : 4 octets de longueur, puis le reste annoncé."""
        try:
            entete_longueur = self._recv_exact(4)
        except OSError as exc:
            raise JanomeError(f"timeout : pas de réponse ({exc})") from exc
        longueur = struct.unpack(">I", entete_longueur)[0]
        reste = self._recv_exact(longueur - 4)
        raw = entete_longueur + reste
        if self.verbose:
            print(f"  RX {raw!r}")
        rep = analyser_trame_eth(raw)
        if rep.cmd == "e":
            desc = CODES_E.get(rep.sous_cmd, f"code {rep.sous_cmd}")
            raise JanomeError(f"erreur robot e{rep.sous_cmd} : {desc}")
        return rep

    def _requete(self, cmd: str, sous_cmd: str, donnees: str = "") -> ReponseJanome:
        with self._lock:
            self._envoyer(cmd, sous_cmd, donnees)
            return self._lire_trame()

    def _action(self, cmd: str, sous_cmd: str, donnees: str = "",
                timeout_action: float = 60.0) -> ReponseJanome:
        with self._lock:
            self._envoyer(cmd, sous_cmd, donnees)
            rep_tempo = self._lire_trame()
            if rep_tempo.cmd.upper() != cmd:
                raise JanomeError(
                    f"réponse temporaire inattendue : {rep_tempo.cmd!r} (attendu {cmd!r})"
                )
            self._sock.settimeout(timeout_action)
            try:
                rep_finale = self._lire_trame()
            finally:
                self._sock.settimeout(self._timeout)
        if rep_finale.donnees.upper().startswith("FFFF"):
            raise JanomeError(
                "robot a retourné FFFF : vérifier mode External Run, "
                "Start Channel=Ethernet, départ non inhibé (statut ?)"
            )
        return rep_finale

    # ------------------------------------------------------------------ lecture
    def info(self) -> dict:
        """B0 : infos matériel et version logiciel."""
        rep = self._requete("B", "0")
        return {"raw": rep.donnees}

    def statut(self) -> dict:
        """B1 : état du robot (mode, programme, code d'état)."""
        from .janome import ETATS_B1, MODES_B1
        rep = self._requete("B", "1")
        d = rep.donnees
        if len(d) < 24:
            return {"raw": d}
        code_etat = d[16:24]
        return {
            "mode": d[4:6],
            "mode_nom": MODES_B1.get(d[4:6], d[4:6]),
            "programme": int(d[12:16], 16),
            "code_etat": code_etat,
            "etat_nom": ETATS_B1.get(code_etat, code_etat),
            "raw": d,
        }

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
        donnees = f"{type_es:04X}{numero:08X}"
        rep = self._requete("K", "1", donnees)
        return rep.donnees.startswith("0")

    def lire_es(self, type_es: int) -> str:
        """K0 : lit toutes les E/S d'un type donné (hex brut). Type sur 4 car."""
        rep = self._requete("K", "0", f"{type_es:04X}")
        return rep.donnees

    def lire_erreur_systeme(self) -> str:
        """F1 : code de la dernière erreur système."""
        return self._requete("F", "1").donnees

    def lire_erreur_cycle(self) -> str:
        """F2 : code de la dernière erreur de cycle."""
        return self._requete("F", "2").donnees

    def info_point_courant(self) -> str:
        """I0 : infos sur le point en cours (numéro de programme, point, type)."""
        return self._requete("I", "0").donnees

    def brut(self, commande: str) -> str:
        """Commande brute, liste blanche lecture seule uniquement."""
        LISTE_BLANCHE = {"B0", "B1", "N0", "N1", "N2", "K0", "K1", "F1", "F2", "I0"}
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
        self._action("R", "1", f"{numero:04X}")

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
