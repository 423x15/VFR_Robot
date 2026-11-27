"""Recettes : un fichier JSON par recette dans webapp/data/recettes/.

Une recette = le dessin de l'Atelier (éléments en repère plateau) + ses réglages + le matériau.
Le statut « testé en réel » n'est jamais saisi à la main : il est posé par `marquer_teste` à la fin d'un Lancer réel
réussi, et retombe dès que la recette est enregistrée de nouveau (la `version` change).
"""
from __future__ import annotations

import json
import math
import os
import re
import secrets
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

DOSSIER = Path(__file__).parent.parent / "data" / "recettes"
NB_ELEMENTS_MAX = 500
NOM_MAX = 80
_ID = re.compile(r"[a-z0-9-]{1,60}")
_REGLAGES = ("vitesse_mm_s", "z_depot_mm", "z_deplacement_mm", "debit_v", "duree_point_s")


class ErreurRecette(Exception):
    """Recette invalide (message en français, affiché tel quel)."""


class RecetteIntrouvable(ErreurRecette):
    pass


def _dossier(dossier: Path | None) -> Path:
    return Path(dossier) if dossier is not None else DOSSIER


def _maintenant() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def _chemin(id_: str, dossier: Path | None) -> Path:
    if not isinstance(id_, str) or not _ID.fullmatch(id_):
        raise RecetteIntrouvable("Recette introuvable.")
    return _dossier(dossier) / f"{id_}.json"


def _slug(nom: str) -> str:
    texte = unicodedata.normalize("NFD", nom.lower())
    texte = "".join(c for c in texte if not unicodedata.combining(c))
    texte = re.sub(r"[^a-z0-9]+", "-", texte).strip("-")[:40].strip("-")
    return (texte or "recette") + "-" + secrets.token_hex(3)


def _fini(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _verifier_nombres(valeur, chemin="") -> None:
    """Refuse tout nombre non fini (NaN, infini) n'importe où dans la structure."""
    if isinstance(valeur, float) and not math.isfinite(valeur):
        raise ErreurRecette(f"Nombre non valide dans la recette ({chemin or 'racine'}).")
    if isinstance(valeur, dict):
        for k, v in valeur.items():
            _verifier_nombres(v, f"{chemin}.{k}")
    elif isinstance(valeur, list):
        for i, v in enumerate(valeur):
            _verifier_nombres(v, f"{chemin}[{i}]")


def _valider(corps) -> dict:
    if not isinstance(corps, dict):
        raise ErreurRecette("Recette mal formée.")
    nom = corps.get("nom")
    if not isinstance(nom, str) or not nom.strip():
        raise ErreurRecette("Le nom de la recette est obligatoire.")
    if len(nom.strip()) > NOM_MAX:
        raise ErreurRecette(f"Le nom ne doit pas dépasser {NOM_MAX} caractères.")
    materiau = corps.get("materiau", "")
    if not isinstance(materiau, str) or len(materiau) > 80:
        raise ErreurRecette("Le matériau doit être un texte de 80 caractères au plus.")
    reglages = corps.get("reglages")
    if not isinstance(reglages, dict):
        raise ErreurRecette("Les réglages de la recette sont absents.")
    for cle in _REGLAGES:
        if not _fini(reglages.get(cle)):
            raise ErreurRecette(f"Réglage « {cle} » absent ou non numérique.")
    elements = corps.get("elements")
    if not isinstance(elements, list):
        raise ErreurRecette("La liste d'éléments est absente.")
    if len(elements) > NB_ELEMENTS_MAX:
        raise ErreurRecette(f"Trop d'éléments (maximum {NB_ELEMENTS_MAX}).")
    for e in elements:
        if not isinstance(e, dict) or e.get("type") not in ("point", "cordon"):
            raise ErreurRecette("Élément inconnu : seuls « point » et « cordon » sont acceptés.")
    _verifier_nombres(elements, "elements")
    _verifier_nombres(reglages, "reglages")
    return {"nom": nom.strip(), "materiau": materiau.strip(),
            "reglages": {k: reglages[k] for k in _REGLAGES}, "elements": elements}


def _ecrire(chemin: Path, recette: dict) -> None:
    chemin.parent.mkdir(parents=True, exist_ok=True)
    tmp = chemin.with_suffix(".tmp")
    tmp.write_text(json.dumps(recette, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, chemin)


def _charger(chemin: Path) -> dict:
    try:
        recette = json.loads(chemin.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise RecetteIntrouvable("Recette introuvable.") from None
    except (OSError, ValueError):
        raise ErreurRecette("Fichier de recette illisible.") from None
    if not isinstance(recette, dict) or not isinstance(recette.get("elements"), list):
        raise ErreurRecette("Fichier de recette illisible.")
    return recette


def creer(corps: dict, dossier: Path | None = None) -> dict:
    v = _valider(corps)
    id_ = _slug(v["nom"])
    maintenant = _maintenant()
    recette = {"id": id_, **v, "cree": maintenant, "modifie": maintenant,
               "version": 1, "teste_reel": False, "teste_version": None}
    _ecrire(_chemin(id_, dossier), recette)
    return recette


def lire(id_: str, dossier: Path | None = None) -> dict:
    return _charger(_chemin(id_, dossier))


def enregistrer(id_: str, corps: dict, dossier: Path | None = None) -> dict:
    chemin = _chemin(id_, dossier)
    ancienne = _charger(chemin)
    v = _valider(corps)
    recette = {**ancienne, **v, "modifie": _maintenant(), "version": int(ancienne.get("version", 1)) + 1,
               "teste_reel": False, "teste_version": None}
    _ecrire(chemin, recette)
    return recette


def supprimer(id_: str, dossier: Path | None = None) -> None:
    chemin = _chemin(id_, dossier)
    try:
        chemin.unlink()
    except FileNotFoundError:
        raise RecetteIntrouvable("Recette introuvable.") from None


def marquer_teste(id_: str, version: int, dossier: Path | None = None) -> bool:
    """Pose « testé en réel » si la recette n'a pas été enregistrée depuis le lancement (même version)."""
    try:
        chemin = _chemin(id_, dossier)
        recette = _charger(chemin)
    except ErreurRecette:
        return False
    if recette.get("version") != version:
        return False
    recette["teste_reel"] = True
    recette["teste_version"] = version
    _ecrire(chemin, recette)
    return True


def _longueur(chemin) -> float:
    try:
        return sum(math.dist(a, b) for a, b in zip(chemin, chemin[1:]))
    except (TypeError, ValueError):
        return 0.0


def _duree(recette: dict) -> float:
    r = recette.get("reglages", {})
    total = 0.0
    for e in recette["elements"]:
        if e["type"] == "point":
            total += e.get("duree_s") if _fini(e.get("duree_s")) else r.get("duree_point_s", 0)
        else:
            v = e.get("vitesse_mm_s") if _fini(e.get("vitesse_mm_s")) else r.get("vitesse_mm_s", 0)
            if v and v > 0:
                total += _longueur(e.get("chemin", [])) / v
    return total


def resume(recette: dict) -> dict:
    teste = recette.get("teste_reel") and recette.get("teste_version") == recette.get("version")
    return {
        "id": recette.get("id"), "nom": recette.get("nom", ""), "materiau": recette.get("materiau", ""),
        "nb_elements": len(recette["elements"]), "duree_s": _duree(recette),
        "statut": "teste_reel" if teste else "simulation",
        "categorie": "cordons" if any(e.get("type") == "cordon" for e in recette["elements"]) else "potting",
        "modifie": recette.get("modifie", ""), "elements": recette["elements"],
    }


def lister(dossier: Path | None = None) -> list[dict]:
    d = _dossier(dossier)
    if not d.is_dir():
        return []
    sortie = []
    for f in d.glob("*.json"):
        try:
            sortie.append(resume(_charger(f)))
        except ErreurRecette:
            continue                      # fichier corrompu : ignoré, jamais une erreur 500
    sortie.sort(key=lambda r: r["modifie"], reverse=True)
    return sortie
