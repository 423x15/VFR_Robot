"""Suivi du débit sur un tracé qui repasse sur lui-même (recouvrement de jonction), et cadence pendant les rampes."""
import math
import threading
import time

from services.robot import ServiceRobot
from services.trajectoire import PERIODE_RAMPE_S, executer_cordon
from tests.test_trajectoire import _CFG_TEST, _DoseurCompteur

R, CENTRE, TOUR = 20.0, (100.0, 100.0), 2 * math.pi * 20.0
L = 30.0


def _point(s):
    a = s / R
    return (CENTRE[0] + R * math.cos(a), CENTRE[1] + R * math.sin(a))


def _trajet():
    """Un tour + L, débit en rampe de 0 à 5 V sur les L premiers mm et de 5 à 0 sur les L derniers."""
    n = int(TOUR + L)
    s = [i * (TOUR + L) / n for i in range(n + 1)]
    return [_point(x) for x in s], [5.0 * max(0.0, min(1.0, x / L, (TOUR + L - x) / L)) for x in s]


class _Doseur(_DoseurCompteur):
    def __init__(self):
        super().__init__()
        self.debits = []

    def regler_debit(self, v):
        self.debits.append(v)


class _Robot:
    """Avance de `pas` mm à chaque position, avec une erreur radiale (position seulement estimée)."""

    def __init__(self, pas):
        self.pas, self.periodes = pas, []

    def executer_chemin(self, points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None, progression=None, **kw):
        au_depart()
        s = 0.0
        while s <= TOUR + L:
            x, y = _point(s)
            self.periodes.append((s, progression(x + 0.05, y - 0.05)))
            s += self.pas


def _executer(robot):
    points, tensions = _trajet()
    doseur, erreurs = _Doseur(), []
    cfg = {**_CFG_TEST, "vitesse_avance_mm_s": 30.0, "materiau": {**_CFG_TEST["materiau"], "pre_dosage_s": 0.0}}
    executer_cordon(points, robot, doseur, cfg, lambda *a: None, lambda: None, erreurs.append, threading.Event(),
                    tensions=tensions, retour_origine=False)
    assert erreurs == []
    return doseur.debits[:-1]                       # la dernière écriture remet la consigne du matériau


def test_le_debit_ne_saute_jamais_au_second_passage():
    for pas in (1.0, 3.0):
        debits = _executer(_Robot(pas))
        sommet = debits.index(max(debits))
        dernier_sommet = len(debits) - 1 - debits[::-1].index(max(debits))
        assert max(debits) > 4.9
        assert debits[:sommet + 1] == sorted(debits[:sommet + 1])                          # montée continue
        assert all(v > 4.9 for v in debits[sommet:dernier_sommet + 1])                     # plateau
        assert debits[dernier_sommet:] == sorted(debits[dernier_sommet:], reverse=True)    # descente continue
        assert debits[-1] < 1.0


def test_cadence_rapide_seulement_pendant_les_rampes():
    robot = _Robot(1.0)
    _executer(robot)
    dans = [p for s, p in robot.periodes if 2 < s < L - 2 or TOUR + 2 < s < TOUR + L - 2]
    plateau = [p for s, p in robot.periodes if L + 10 < s < TOUR - 10]
    assert dans and all(p == PERIODE_RAMPE_S for p in dans)
    assert plateau and all(p is None for p in plateau)


def _compter(retour, duree_s=0.5):
    appels = []

    def progression(x, y):
        appels.append((x, y))
        return retour

    fin = ServiceRobot._suivre_position([((0.0, 0.0), {"type": "ligne", "fin": (100.0, 0.0)})], 100.0, progression)
    time.sleep(duree_s)
    fin.set()
    return appels


def test_la_valeur_rendue_par_progression_regle_la_cadence():
    lent, rapide = len(_compter(None)), len(_compter(PERIODE_RAMPE_S))
    assert 3 <= lent <= 6
    assert rapide >= 2 * lent - 1


def test_la_position_estimee_va_jusqu_au_bout_du_troncon():
    """La rampe de fin se joue sur les derniers mm : la position estimée ne doit pas rester bloquée à 97 %."""
    appels = _compter(None, duree_s=1.25)            # tronçon de 1 s
    assert appels[-1][0] == 100.0


def test_tres_petite_forme_le_debit_ne_tombe_pas_au_milieu():
    """Boucle de 9,4 mm (lettre « o ») : la recherche vers l'avant ne doit pas atteindre le second passage."""
    r, L_petit = 1.5, 2 * math.pi * 1.5 / 4
    tour = 2 * math.pi * r
    total = tour + L_petit

    def point(s):
        return (CENTRE[0] + r * math.cos(s / r), CENTRE[1] + r * math.sin(s / r))

    n = 57
    s = [i * total / n for i in range(n + 1)]
    points = [point(x) for x in s]
    tensions = [5.0 * max(0.0, min(1.0, x / L_petit, (total - x) / L_petit)) for x in s]
    doseur, erreurs, au_milieu = _Doseur(), [], []

    class Robot:
        def executer_chemin(self, points_, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None, progression=None, **kw):
            au_depart()
            x = 0.0
            while x <= total:
                u, v = point(x)
                progression(u + 0.05, v - 0.05)
                if L_petit + 1 < x < tour - 1:
                    au_milieu.append(doseur.debits[-1])
                x += 0.3

    cfg = {**_CFG_TEST, "vitesse_avance_mm_s": 10.0, "materiau": {**_CFG_TEST["materiau"], "pre_dosage_s": 0.0}}
    executer_cordon(points, Robot(), doseur, cfg, lambda *a: None, lambda: None, erreurs.append, threading.Event(),
                    tensions=tensions, retour_origine=False, deja_echantillonne=True)
    assert erreurs == []
    assert au_milieu and min(au_milieu) > 4.0
