"""Arrêt et dosage arrivent de fils différents : un ARRÊT ne doit jamais se glisser au milieu d'un dosage."""
import threading

import main  # noqa: F401 — ajoute banc-dosage au chemin d'import
from services.doseur import ServiceDoseur


def test_arret_pendant_un_dosage_en_cours_d_envoi_laisse_le_relais_ouvert():
    doseur = ServiceDoseur(sim=True)
    entre, continuer = threading.Event(), threading.Event()
    flash_on = doseur.relay.flash_on

    def flash_lent(ch, duree):
        entre.set()                      # vérifications passées, trame pas encore envoyée
        continuer.wait(2.0)
        flash_on(ch, duree)

    doseur.relay.flash_on = flash_lent
    dosage = threading.Thread(target=doseur.doser, args=(5.0,))
    dosage.start()
    assert entre.wait(1.0)
    arret = threading.Thread(target=doseur.arret_urgence)
    arret.start()
    arret.join(0.3)                      # sans verrou, l'arrêt passe ici, AVANT que le relais se ferme
    continuer.set()
    dosage.join(2.0)
    arret.join(2.0)
    assert not doseur.relay.relais()[doseur.CH_DOSAGE - 1]
