"""Affichage du code PIN dans la fenêtre des lanceurs (api/banniere.py)."""
import logging
import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from api.banniere import banniere, est_bruit_de_login


def test_une_seule_ligne_en_taille_normale():
    assert banniere("048213", couleur=False) == "Webapp access PIN code: 048213"


def test_jaune_et_gras():
    assert banniere("048213", couleur=True) == "\x1b[1;93mWebapp access PIN code: 048213\x1b[0m"


def test_couleur_seulement_sur_demande():
    assert "\x1b[" not in banniere("123456", couleur=False)
    colore = banniere("123456", couleur=True)
    assert "\x1b[" in colore
    assert re.sub(r"\x1b\[[0-9;]*m", "", colore) == banniere("123456", couleur=False)


@pytest.mark.parametrize("message, bruit", [
    ('127.0.0.1:5 - "GET / HTTP/1.1" 303', True),
    ('127.0.0.1:5 - "GET /app/public/login.html HTTP/1.1" 200', True),
    ('127.0.0.1:5 - "GET /app/public/theme.js HTTP/1.1" 304', True),
    ('127.0.0.1:5 - "GET /app/public/absent.js HTTP/1.1" 404', False),
    ('127.0.0.1:5 - "POST /api/auth/login HTTP/1.1" 401', False),
    ('127.0.0.1:5 - "GET /api/config HTTP/1.1" 200', False),
])
def test_seuls_les_chargements_reussis_de_la_page_de_code_sont_masques(message, bruit):
    assert est_bruit_de_login(message) is bruit


@pytest.mark.parametrize("chemin", ["/app/public/../js/x.js", "/app/public/%2e%2e/secret"])
def test_une_tentative_de_contournement_reste_dans_les_logs(chemin):
    assert est_bruit_de_login(f'127.0.0.1:5 - "GET {chemin} HTTP/1.1" 303') is False
