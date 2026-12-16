"""Affichage du code PIN en jaune gras dans la fenêtre des lanceurs (.bat et .command)."""
from __future__ import annotations

import os
import re
import sys

_JAUNE_GRAS, _FIN = "\x1b[1;93m", "\x1b[0m"


def banniere(pin: str, couleur: bool) -> str:
    ligne = f"Webapp access PIN code: {pin}"
    return f"{_JAUNE_GRAS}{ligne}{_FIN}" if couleur else ligne


def afficher(pin: str) -> None:
    couleur = sys.stdout.isatty() and "NO_COLOR" not in os.environ
    if couleur and os.name == "nt":
        os.system("")                             # active les séquences ANSI dans la console Windows
    texte = "\n" + banniere(pin, couleur) + "\n"
    try:
        print(texte, flush=True)
    except UnicodeEncodeError:                    # chiffres non latins dans VFR_PIN, console sans UTF-8
        print(texte.encode("ascii", "backslashreplace").decode(), flush=True)


def est_bruit_de_login(message: str) -> bool:
    """Chargement réussi de la page de code : ces lignes de log feraient défiler le code hors de la fenêtre."""
    if ".." in message or "%" in message:         # tentative de contournement du préfixe public : à garder
        return False
    return re.search(r'"GET (/|/app/public/\S*) HTTP/[\d.]+" (200|303|304)\b', message) is not None
