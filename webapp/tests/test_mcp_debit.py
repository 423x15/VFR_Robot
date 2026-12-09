"""Estimation approximative de la tension de débit (garde-fou, à régler au banc)."""
import math

import pytest

from serveur_mcp import debit
from serveur_mcp.erreurs import ErreurMCP

XS180 = {"debit_max_ml_min": 0.35, "debit_min_ml_min": 0.0044}


def test_debit_requis_cordon_2mm_a_10mm_s():
    assert debit.debit_requis_ul_s(2, 10) == pytest.approx(31.4159, abs=1e-3)


def test_cordon_trop_gros_pour_le_stylo():
    r = debit.estimer_tension(2, 10, XS180)
    assert r["estimate"] is True and r["faisable"] is False
    assert r["tension_v"] == pytest.approx(53.85, abs=0.01)
    assert r["vitesse_max_mm_s"] == pytest.approx(1.857, abs=1e-3)
    assert r["debit_max_ul_s"] == pytest.approx(5.8333, abs=1e-3)
    assert any("maximum" in a for a in r["avertissements"])


def test_cordon_fin_faisable():
    r = debit.estimer_tension(0.5, 5, XS180)
    assert r["faisable"] is True and r["tension_v"] == pytest.approx(1.683, abs=1e-3)
    assert r["avertissements"] == []


def test_sous_le_minimum_regule():
    r = debit.estimer_tension(0.1, 1.0, XS180)          # 0,00785 µl/s < 0,0733 µl/s
    assert any("minimum" in a for a in r["avertissements"])


def test_sans_debit_max_pas_d_estimation():
    with pytest.raises(ErreurMCP, match="Set the maximum flow first"):
        debit.estimer_tension(2, 10, {"debit_max_ml_min": None, "debit_min_ml_min": None})
    with pytest.raises(ErreurMCP, match="Set the maximum flow first"):
        debit.estimer_tension(2, 10, {})


@pytest.mark.parametrize("d,v", [(0, 10), (-1, 10), (2, 0), (2, -5), (float("nan"), 10), (2, float("inf"))])
def test_entrees_invalides(d, v):
    with pytest.raises(ErreurMCP):
        debit.estimer_tension(d, v, XS180)


def test_debit_max_invalide():
    with pytest.raises(ErreurMCP):
        debit.estimer_tension(2, 10, {"debit_max_ml_min": 0})
