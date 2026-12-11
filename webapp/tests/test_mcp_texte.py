"""Texte du MCP : mise en page identique à celle de l'Atelier (fichier de référence produit par le JavaScript)."""
import json
from pathlib import Path

import pytest

from serveur_mcp import texte

REFERENCE = Path(__file__).parent / "fixtures" / "texte-parite.json"


def proches(a, b, tol=1e-6):
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) <= tol
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(proches(x, y, tol) for x, y in zip(a, b))
    return a == b


def test_memes_tracés_que_l_atelier():
    cas = json.loads(REFERENCE.read_text(encoding="utf-8"))
    assert len(cas) >= 3
    for c in cas:
        r = texte.traits_texte(c["message"], tuple(c["origine"]), c["hauteur_mm"])
        attendu = c["resultat"]
        assert set(r) == set(attendu)
        for cle in attendu:
            assert proches(r[cle], attendu[cle]), (c["message"], cle)


def test_normalisation_comme_l_atelier():
    assert texte.normaliser_message("Été à Paris") == ("ETE A PARIS", [])
    assert texte.normaliser_message("a#b€") == ("AB", ["#", "€"])
    assert texte.normaliser_message("ab\r\ncd") == ("AB\nCD", [])
