"""Les tests tournent sans code PIN (sauf test_auth.py, qui l'active explicitement)."""
import os

os.environ.setdefault("VFR_PIN", "aucun")
