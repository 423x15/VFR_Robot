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
DELAI_APRES_R4 = 2.0   # s : attente de la réponse finale après un R4 accepté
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
        # Suivi d'une action en cours (R0/R2/R3/M*) pour pouvoir envoyer R4 depuis un
        # autre thread pendant que l'action bloque la lecture.
        self._action_en_cours = False
        self._arret_demande = False
        self.reponses_r4: list[str] = []
        self.derniere_action_interrompue = False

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
            # Une réponse tardive d'une commande précédente (ex. R1 arrivée après un timeout)
            # peut traîner sur la liaison : on l'écarte au lieu de la prendre pour la bonne.
            for _ in range(4):
                rep = self._lire_trame()
                if rep.cmd == cmd.lower() and rep.sous_cmd == sous_cmd:
                    return rep
                if self.verbose:
                    print(f"  (réponse {rep.cmd}{rep.sous_cmd} écartée, attendu {cmd.lower()}{sous_cmd})")
            raise JanomeError(f"pas de réponse {cmd.lower()}{sous_cmd} (liaison désynchronisée ?)")

    def _lire_trame_action(self) -> ReponseJanome:
        """Lit la prochaine trame d'une action en cours, en mettant à part les réponses
        à un R4 envoyé pendant ce temps (accusés `R4`/`r4…` ou erreur `e…`).

        Constaté sur le robot : après un R4 accepté (`r40000`) le robot reste en pause
        (état 00000028) et n'envoie PAS la réponse finale de l'action. On n'attend donc
        que `DELAI_APRES_R4` ; sans réponse, l'action est déclarée interrompue (FFFF)."""
        while True:
            r4_accepte = self._arret_demande and "0000" in self.reponses_r4
            if r4_accepte:
                self._sock.settimeout(DELAI_APRES_R4)
            try:
                rep = self._lire_trame()
            except JanomeError as exc:
                if r4_accepte and "timeout" in str(exc):
                    return ReponseJanome(cmd="r", sous_cmd="", donnees="FFFF", ok=False)
                if self._arret_demande and not self.reponses_r4 and "erreur robot" in str(exc):
                    self.reponses_r4.append(str(exc))   # R4 refusé (ex. e2) : l'action continue
                    continue
                raise
            if rep.cmd.upper() == "R" and rep.sous_cmd == "4":
                self.reponses_r4.append(rep.donnees or "accusé")
                continue
            return rep

    def _action(self, cmd: str, sous_cmd: str, donnees: str = "",
                timeout_action: float = 60.0) -> ReponseJanome:
        with self._lock:
            self._action_en_cours = True
            self._arret_demande = False
            self.reponses_r4 = []
            self.derniere_action_interrompue = False
            try:
                self._envoyer(cmd, sous_cmd, donnees)
                rep_tempo = self._lire_trame_action()
                if rep_tempo.cmd.upper() != cmd:
                    raise JanomeError(
                        f"réponse temporaire inattendue : {rep_tempo.cmd!r} (attendu {cmd!r})"
                    )
                if rep_tempo.cmd == cmd.lower() and rep_tempo.donnees.upper().startswith("FFFF"):
                    # Le robot refuse tout de suite (conditions non remplies) : pas d'accusé
                    # temporaire, directement la réponse finale -1 (constaté sur R3).
                    rep_finale = rep_tempo
                else:
                    self._sock.settimeout(timeout_action)
                    try:
                        rep_finale = self._lire_trame_action()
                    finally:
                        self._sock.settimeout(self._timeout)
            finally:
                self._action_en_cours = False
        if rep_finale.donnees.upper().startswith("FFFF"):
            if self._arret_demande:
                self.derniere_action_interrompue = True   # interrompue par notre R4
                return rep_finale
            raise JanomeError(self._message_ffff(cmd, sous_cmd))
        return rep_finale

    def _message_ffff(self, cmd: str, sous_cmd: str) -> str:
        """`FFFF` = le robot a refusé ou interrompu l'action, sans dire pourquoi. On lui relit tout de suite son état (B1)
        et ses derniers codes d'erreur (F1 système, F2 cycle) pour que le message dise la vraie cause."""
        details: list[str] = []
        mode_ok = canal_ok = True
        self._sock.settimeout(0.5)                       # lectures de diagnostic : jamais longtemps
        try:
            try:
                st = self.statut()
                details.append(f"état {st.get('etat_nom', st.get('code_etat', '?'))}, mode {st.get('mode_nom', '?')}, "
                               f"canal {st.get('canal_nom', '?')}")
                mode_ok, canal_ok = st.get("mode") == "02", st.get("canal") == "04"
                details.append(f"erreur système F1 = {self.lire_erreur_systeme() or '—'}")
                details.append(f"erreur de cycle F2 = {self.lire_erreur_cycle() or '—'}")
            except (JanomeError, OSError):
                if not details:
                    details.append("état du robot illisible")      # la 1re lecture a échoué : on n'insiste pas
        finally:
            self._sock.settimeout(self._timeout)
        if mode_ok and canal_ok:
            conseil = ("le robot a refusé ou interrompu le mouvement (course, vitesse, arc, point trop proche…) : "
                       "relever les codes d'erreur ci-dessus")
        else:
            conseil = "vérifier mode External Run, Start Channel=Ethernet, départ non inhibé"
        return f"robot a retourné FFFF sur {cmd}{sous_cmd} ({' ; '.join(details)}) : {conseil}"

    # ------------------------------------------------------------------ lecture
    def info(self) -> dict:
        """B0 : infos matériel et version logiciel."""
        rep = self._requete("B", "0")
        return {"raw": rep.donnees}

    def statut(self) -> dict:
        """B1 : état du robot (mode, canal, programme, code d'état)."""
        from .janome import decoder_b1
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
        """R4 : arrêt temporaire. Toujours autorisé.

        Si une action bloque la connexion (R3, M1…), R4 est envoyé tout de suite, sans
        verrou ni attente de réponse : l'action en cours la recevra et la mettra de côté
        (`reponses_r4`). Le robot n'accepte qu'une seule connexion TCP."""
        if self._action_en_cours:
            self._arret_demande = True
            self._envoyer("R", "4")
            return
        self._requete("R", "4")

    # ------------------------------------------------------------------ JOG (M4 / M5 / M6)
    # Source : manuel « Communication Control » §7.4 (via NotebookLM), PAS ENCORE VALIDÉ sur le robot.
    # M4 démarre, M5 (sans réponse) doit arriver toutes les 100 ms sinon le robot s'arrête seul au
    # bout de 150 ms, M6 arrête. JR3303N-BC : 3 axes seulement (pas de R).
    JOG_AXES = {"X": 0, "Y": 1, "Z": 2}
    # Format M4 (confirmé au banc le 2026-11-25 : Y et Z refusés avec l'ancien format) :
    # réservé "00"(2) + axe(2) + sens(2) + niveau(2) + outil(56 zéros) = 64 car.
    # axe 00 X, 01 Y, 02 Z ; sens 00 +, 01 − ; niveau 00 basse, 01 moyenne, 02 haute.

    @classmethod
    def _donnees_m4(cls, axe: str, sens: int, niveau: int) -> str:
        """Données de M4 : réservé(2) + axe(2) + sens(2) + niveau(2) + outil(56 zéros)."""
        if axe not in cls.JOG_AXES:
            raise ValueError(f"axe JOG inconnu : {axe!r} (X, Y ou Z ; ce robot n'a pas d'axe R)")
        if sens not in (1, -1):
            raise ValueError(f"sens JOG invalide : {sens!r} (1 ou -1)")
        if niveau not in (0, 1, 2):
            raise ValueError(f"niveau de vitesse JOG invalide : {niveau!r} (0 basse, 1 moyenne, 2 haute)")
        return "00" + f"{cls.JOG_AXES[axe]:02d}" + ("00" if sens == 1 else "01") + f"{niveau:02d}" + "0" * 56

    def jog_demarrer(self, axe: str, sens: int, niveau: int = 0) -> None:
        """M4 : démarre un déplacement manuel (niveau 0 = vitesse basse). Il faut ensuite appeler
        `jog_entretenir()` toutes les 100 ms, puis `jog_arreter()`."""
        self._verif_arme()
        rep = self._requete("M", "4", self._donnees_m4(axe, sens, niveau))
        if not rep.donnees.upper().startswith("0000"):
            raise JanomeError(f"M4 refusé ({rep.donnees}) : vérifier mode External Run, Start Channel=Ethernet, "
                              "robot en attente (standby), servos activés (R0 fait ?)")

    def jog_entretenir(self) -> None:
        """M5 : maintient le JOG (sans réponse en fonctionnement normal)."""
        with self._lock:
            self._envoyer("M", "5", "02")

    def jog_arreter(self) -> bool:
        """M6 : arrête le JOG. Toujours permis. True si le robot confirme (0000). Constaté au banc : M6 sans JOG
        actif répond aussi 0000 (inoffensif), pas FFFF."""
        rep = self._requete("M", "6")
        return rep.donnees.upper().startswith("0000")

    # ------------------------------------------------------------------ déplacements
    # Encodage d'une position (56 car.) : Righty + X Y Z R MT1 MT2, chaque champ en 8 hex signés,
    # 0,0005 mm (ou °) par compte. Validé sur le robot réel pour M1 en X, Y, Z (R non confirmé).
    @staticmethod
    def _encoder_coord(valeur: float) -> str:
        return format(round(valeur / 0.0005) & 0xFFFFFFFF, "08X")

    @classmethod
    def _encoder_position(cls, x_mm: float, y_mm: float, z_mm: float, r_deg: float = 0.0) -> str:
        return ("00000001"                                   # système de coordonnées Righty
                + cls._encoder_coord(x_mm) + cls._encoder_coord(y_mm)
                + cls._encoder_coord(z_mm) + cls._encoder_coord(r_deg)
                + "00000000" + "00000000")                   # MT1, MT2 (non utilisés)

    @staticmethod
    def _encoder_vitesse(vitesse_mm_s: float) -> str:
        """Vitesse CP sur 4 hex, pas de 0,1 mm/s (20 mm/s -> 200 -> `00C8`)."""
        n = round(vitesse_mm_s * 10)
        if not 1 <= n <= 0xFFFF:
            raise ValueError(f"vitesse hors plage : {vitesse_mm_s} mm/s")
        return format(n, "04X")

    def aller_a(self, x_mm: float, y_mm: float, z_mm: float,
                r_deg: float = 0.0) -> None:
        """M1 : mouvement PTP vers (x, y, z) mm, r degrés (bloque jusqu'à l'arrivée)."""
        self._verif_arme()
        self._action("M", "1", self._encoder_position(x_mm, y_mm, z_mm, r_deg),
                     timeout_action=120.0)

    def ligne_a(self, x_mm: float, y_mm: float, z_mm: float, vitesse_mm_s: float,
                r_deg: float = 0.0) -> None:
        """M2 : ligne droite CP vers (x, y, z) à vitesse constante (bloque jusqu'à l'arrivée).

        Trame (source NotebookLM, SUM recalculée, PAS ENCORE VALIDÉE sur le robot) :
        vitesse(4) + position(56)."""
        self._verif_arme()
        donnees = self._encoder_vitesse(vitesse_mm_s) + self._encoder_position(x_mm, y_mm, z_mm, r_deg)
        self._action("M", "2", donnees, timeout_action=120.0)

    # types de point de M7
    M7_PASSAGE, M7_ARC, M7_FIN = 0, 1, 2
    M7_POINTS_MAX = 250          # point de départ (position courante) compris

    def chemin_continu(self, points: list[tuple[float, float, float, int]], vitesse_mm_s: float,
                       timeout_s: float = 600.0) -> None:
        """M7 : enchaîne lignes et arcs SANS arrêt entre les segments (source NotebookLM, trame à
        valider sur le robot). `points` = points cibles (le point 1 est la position courante) :
        (x, y, z, type) avec type M7_PASSAGE (ligne vers ce point, on continue), M7_ARC (point
        intermédiaire d'un arc, vers le milieu de l'arc, suivi du point d'arrivée) ou M7_FIN (dernier).
        Trame : nb de points N (4 hex, départ compris) + par point cible [vitesse(4) + type(4) + position(56)]."""
        self._verif_arme()
        if not 1 <= len(points) <= self.M7_POINTS_MAX - 1:
            raise ValueError(f"M7 : 1 à {self.M7_POINTS_MAX - 1} points cibles (reçu {len(points)})")
        types = [t for *_, t in points]
        if types[-1] != self.M7_FIN or any(t == self.M7_FIN for t in types[:-1]):
            raise ValueError("M7 : seul le dernier point doit être de type FIN")
        if any(t not in (0, 1, 2) for t in types) or any(
                a == self.M7_ARC and b != self.M7_PASSAGE and b != self.M7_FIN for a, b in zip(types, types[1:])):
            raise ValueError("M7 : un point d'arc doit être suivi de son point d'arrivée")
        donnees = f"{len(points) + 1:04X}"
        for x, y, z, t in points:
            donnees += self._encoder_vitesse(vitesse_mm_s) + f"{t:04X}" + self._encoder_position(x, y, z)
        self._action("M", "7", donnees, timeout_action=timeout_s)

    def arc_par(self, milieu: tuple[float, float, float], fin: tuple[float, float, float],
                vitesse_mm_s: float, vitesse_fin_mm_s: float | None = None) -> None:
        """M3 : arc CP depuis la position courante, par un point intermédiaire jusqu'à `fin`.

        Le point intermédiaire doit être à peu près au milieu de l'arc (sinon erreur 22
        « CP Speed Over »). Trame (source NotebookLM, PAS ENCORE VALIDÉE sur le robot) :
        vitesse1(4) + position milieu(56) + vitesse2(4) + position fin(56)."""
        self._verif_arme()
        v2 = vitesse_mm_s if vitesse_fin_mm_s is None else vitesse_fin_mm_s
        donnees = (self._encoder_vitesse(vitesse_mm_s) + self._encoder_position(*milieu)
                   + self._encoder_vitesse(v2) + self._encoder_position(*fin))
        self._action("M", "3", donnees, timeout_action=120.0)
