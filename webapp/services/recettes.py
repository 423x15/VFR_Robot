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
import tempfile
import threading
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

DOSSIER = Path(__file__).parent.parent / "data" / "recettes"
NB_ELEMENTS_MAX = 500
NOM_MAX = 80
COORD_MAX = 5000.0                      # mm : bien au-delà de toute course de robot, filtre seulement les valeurs absurdes
_VERROU = threading.RLock()             # lecture → comparaison → écriture d'une recette : un seul fil à la fois
_ID = re.compile(r"[a-z0-9-]{1,60}")
_REGLAGES = ("vitesse_mm_s", "debit_v", "duree_point_s")
# hauteurs : en mm au-dessus de la surface (depuis le 2026-12-07), ou Z absolus des recettes anciennes (converties à l'ouverture)
_HAUTEURS = (("hauteur_mm", "hauteur_deplacement_mm"), ("z_depot_mm", "z_deplacement_mm"))
CHAMPS_META = ("description", "application", "produit", "diametre_cordon_mm", "tags", "videos")
_VISIBILITES = ("publique", "client")          # vidéo publique (générique, YouTube) ou privée (sur la pièce du client)
_REGLAGES_FACULTATIFS = ("pre_dosage_s", "epaisseur_mm")   # absents des recettes anciennes
_BORNES_FACULTATIFS = {"pre_dosage_s": (0, 2), "epaisseur_mm": (0, 100)}


class ErreurRecette(Exception):
    """Recette invalide (message in English, shown as is)."""


class RecetteIntrouvable(ErreurRecette):
    pass


def _dossier(dossier: Path | None) -> Path:
    return Path(dossier) if dossier is not None else DOSSIER


def _maintenant() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def _chemin(id_: str, dossier: Path | None) -> Path:
    if not isinstance(id_, str) or not _ID.fullmatch(id_):
        raise RecetteIntrouvable("Recipe not found.")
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
        raise ErreurRecette(f"Invalid number in the recipe ({chemin or 'root'}).")
    if isinstance(valeur, dict):
        for k, v in valeur.items():
            _verifier_nombres(v, f"{chemin}.{k}")
    elif isinstance(valeur, list):
        for i, v in enumerate(valeur):
            _verifier_nombres(v, f"{chemin}[{i}]")


def _coord(v) -> bool:
    return _fini(v) and abs(v) <= COORD_MAX


def _valider_element(e) -> None:
    if not isinstance(e, dict) or e.get("type") not in ("point", "cordon"):
        raise ErreurRecette("Unknown element: only “point” and “cordon” are accepted.")
    if e["type"] == "point":
        if not (_coord(e.get("x")) and _coord(e.get("y"))):
            raise ErreurRecette("Malformed dot: x and y must be reasonable numbers (mm).")
        return
    chemin = e.get("chemin")
    if (not isinstance(chemin, list) or len(chemin) < 2
            or not all(isinstance(p, list) and len(p) == 2 and _coord(p[0]) and _coord(p[1]) for p in chemin)):
        raise ErreurRecette("Malformed bead: the path must have at least 2 reasonable points [u, v] (mm).")
    r = e.get("recouvrement_mm")                            # recouvrement de jonction ; absent ou null = automatique
    if r is not None and not (_fini(r) and 0 <= r <= 100000):
        raise ErreurRecette("Malformed bead: the seam overlap must be a length in mm, 0 or more.")


def _valider_piece(p) -> None:
    pose = p.get("pose") if isinstance(p, dict) else None
    if not (isinstance(p, dict) and isinstance(p.get("id"), str) and re.fullmatch(r"[0-9a-f]{16}", p["id"])
            and isinstance(pose, dict) and all(_fini(pose.get(k)) for k in ("u", "v", "angle_deg"))
            and (p.get("z0") is None or _fini(p["z0"])) and _fini(p.get("marge")) and 1 <= p["marge"] <= 50):
        raise ErreurRecette("Malformed part in the recipe.")
    _verifier_nombres(p, "piece")


def _valider_image_fond(i) -> dict:
    """Image posée sur le plateau (fichier dans data/images/) : `u`, `v` = centre, en mm."""
    if not (isinstance(i, dict) and isinstance(i.get("id"), str) and re.fullmatch(r"[0-9a-f]{16}", i["id"])
            and _coord(i.get("u")) and _coord(i.get("v"))
            and _fini(i.get("largeur_mm")) and 1 <= i["largeur_mm"] <= 2 * COORD_MAX):
        raise ErreurRecette("Malformed background image in the recipe.")
    return {k: i[k] for k in ("id", "u", "v", "largeur_mm")}


def _texte(valeur, nom: str, maxi: int) -> str:
    if not isinstance(valeur, str) or len(valeur) > maxi:
        raise ErreurRecette(f"“{nom}” must be text of at most {maxi} characters.")
    return valeur.strip()


def _valider_video(v) -> dict:
    if not isinstance(v, dict):
        raise ErreurRecette("Malformed video entry.")
    url = v.get("url")
    if not (isinstance(url, str) and 0 < len(url) <= 500 and re.match(r"https?://\S+$", url)):
        raise ErreurRecette("Video URL must start with http:// or https:// (500 characters at most).")
    if v.get("visibilite") not in _VISIBILITES:
        raise ErreurRecette("Video visibility must be “publique” or “client”.")
    return {"url": url, "visibilite": v["visibilite"], "note": _texte(v.get("note", ""), "note", 200)}


DOSSIER_MAX = 40


def _valider_dossier(v) -> str:
    """Nom de dossier (rangement de la page Recettes) : 40 caractères au plus, sans caractère de contrôle ; « » = retiré."""
    if v is None:
        return ""
    if not isinstance(v, str) or any(unicodedata.category(c) == "Cc" for c in v):
        raise ErreurRecette("The folder name must be plain text.")
    v = v.strip()
    if len(v) > DOSSIER_MAX:
        raise ErreurRecette(f"The folder name must not exceed {DOSSIER_MAX} characters.")
    return v


def _valider_meta(corps: dict) -> dict:
    """Champs facultatifs : seuls ceux présents dans le corps sont renvoyés (donc écrits)."""
    sortie = {}
    if "description" in corps:
        sortie["description"] = _texte(corps["description"], "description", 500)
    for cle in ("application", "produit"):
        if cle in corps:
            sortie[cle] = _texte(corps[cle], cle, 80)
    if "diametre_cordon_mm" in corps:
        d = corps["diametre_cordon_mm"]
        if d is not None and not (_fini(d) and 0.1 <= d <= 20):
            raise ErreurRecette("The bead diameter must be a number between 0.1 and 20 mm.")
        sortie["diametre_cordon_mm"] = d
    if "tags" in corps:
        t = corps["tags"]
        if not (isinstance(t, list) and len(t) <= 10 and all(isinstance(x, str) and 0 < len(x.strip()) <= 30 for x in t)):
            raise ErreurRecette("Tags must be a list of at most 10 short texts (30 characters each).")
        sortie["tags"] = [x.strip() for x in t]
    if "videos" in corps:
        v = corps["videos"]
        if not (isinstance(v, list) and len(v) <= 10):
            raise ErreurRecette("Videos must be a list of at most 10 entries.")
        sortie["videos"] = [_valider_video(x) for x in v]
    return sortie


def _valider(corps) -> dict:
    if not isinstance(corps, dict):
        raise ErreurRecette("Malformed recipe.")
    nom = corps.get("nom")
    if not isinstance(nom, str) or not nom.strip():
        raise ErreurRecette("The recipe name is required.")
    if len(nom.strip()) > NOM_MAX:
        raise ErreurRecette(f"The name must not exceed {NOM_MAX} characters.")
    materiau = corps.get("materiau", "")
    if not isinstance(materiau, str) or len(materiau) > 80:
        raise ErreurRecette("The material must be text of at most 80 characters.")
    reglages = corps.get("reglages")
    if not isinstance(reglages, dict):
        raise ErreurRecette("The recipe settings are missing.")
    for cle in _REGLAGES:
        if not _fini(reglages.get(cle)):
            raise ErreurRecette(f"Setting “{cle}” missing or not numeric.")
    hauteurs = next((h for h in _HAUTEURS if all(_fini(reglages.get(c)) for c in h)), None)
    if hauteurs is None:
        raise ErreurRecette("Settings “hauteur_mm” and “hauteur_deplacement_mm” missing or not numeric.")
    for cle in _REGLAGES_FACULTATIFS:
        bas, haut = _BORNES_FACULTATIFS[cle]
        if cle in reglages and not (_fini(reglages[cle]) and bas <= reglages[cle] <= haut):
            raise ErreurRecette(f"Setting “{cle}” must be a number between {bas} and {haut}.")
    elements = corps.get("elements")
    if not isinstance(elements, list):
        raise ErreurRecette("The element list is missing.")
    if len(elements) > NB_ELEMENTS_MAX:
        raise ErreurRecette(f"Too many elements (maximum {NB_ELEMENTS_MAX}).")
    for e in elements:
        _valider_element(e)
    _verifier_nombres(elements, "elements")
    _verifier_nombres(reglages, "reglages")
    piece = corps.get("piece")
    if piece is not None:
        _valider_piece(piece)
    fond = corps.get("image_fond")
    extra = {"image_fond": _valider_image_fond(fond)} if fond is not None else {}    # écrit seulement s'il y en a une
    return {"nom": nom.strip(), "materiau": materiau.strip(), "piece": piece, **extra,
            "reglages": {k: reglages[k] for k in _REGLAGES + hauteurs + tuple(c for c in _REGLAGES_FACULTATIFS if c in reglages)},
            "elements": elements, **_valider_meta(corps)}


def _ecrire(chemin: Path, recette: dict) -> None:
    chemin.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=chemin.parent, suffix=".tmp", delete=False) as f:
        json.dump(recette, f, ensure_ascii=False, indent=1)
        tmp = f.name
    os.replace(tmp, chemin)


def _charger(chemin: Path) -> dict:
    try:
        recette = json.loads(chemin.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise RecetteIntrouvable("Recipe not found.") from None
    except (OSError, ValueError, RecursionError):
        raise ErreurRecette("Recipe file unreadable.") from None
    if (not isinstance(recette, dict) or not isinstance(recette.get("elements"), list)
            or not all(isinstance(e, dict) for e in recette["elements"])):
        raise ErreurRecette("Recipe file unreadable.")
    recette["id"] = chemin.stem                      # l'identité vient du nom de fichier, jamais du contenu
    return recette


def creer(corps: dict, dossier: Path | None = None) -> dict:
    v = _valider(corps)
    id_ = _slug(v["nom"])
    maintenant = _maintenant()
    recette = {"id": id_, **v, "cree": maintenant, "modifie": maintenant,
               "version": 1, "teste_reel": False, "teste_version": None}
    with _VERROU:
        _ecrire(_chemin(id_, dossier), recette)
    return recette


def lire(id_: str, dossier: Path | None = None) -> dict:
    return _charger(_chemin(id_, dossier))


def enregistrer(id_: str, corps: dict, dossier: Path | None = None) -> dict:
    chemin = _chemin(id_, dossier)
    v = _valider(corps)
    with _VERROU:
        ancienne = _charger(chemin)
        recette = {**ancienne, **v, "modifie": _maintenant(), "version": int(ancienne.get("version", 1)) + 1,
                   "teste_reel": False, "teste_version": None}
        if "image_fond" in corps and corps["image_fond"] is None:      # null explicite : l'image est retirée
            recette.pop("image_fond", None)
        _ecrire(chemin, recette)
    return recette


def mettre_a_jour(id_: str, transformation, dossier: Path | None = None) -> dict:
    """Lit la recette, applique `transformation(corps_editable) -> corps` et l'enregistre, le tout sous le verrou
    (version +1, statut « testé en réel » effacé comme pour tout enregistrement)."""
    chemin = _chemin(id_, dossier)
    with _VERROU:
        courante = _charger(chemin)
        corps = {k: courante[k] for k in ("nom", "materiau", "reglages", "elements", "piece", "image_fond", *CHAMPS_META) if k in courante}
        return enregistrer(id_, transformation(corps), dossier)


def modifier_meta(id_: str, corps, dossier: Path | None = None) -> dict:
    """Écrit `dossier` et/ou `videos` SANS nouvelle version : le dessin n'a pas changé, « testé en réel » reste valable
    (et `marquer_teste` d'un lancement en cours réussit encore). La date du fichier est conservée, comme dans `marquer_teste`."""
    if not isinstance(corps, dict) or not ({"dossier", "videos"} & corps.keys()):
        raise ErreurRecette("Nothing to change: give “dossier” and/or “videos”.")
    nouveau = {}
    if "dossier" in corps:
        nouveau["dossier"] = _valider_dossier(corps["dossier"])
    if "videos" in corps:
        nouveau.update(_valider_meta({"videos": corps["videos"]}))
    chemin = _chemin(id_, dossier)
    with _VERROU:
        recette = _charger(chemin)
        for cle, valeur in nouveau.items():
            if cle == "dossier" and not valeur:
                recette.pop("dossier", None)
            else:
                recette[cle] = valeur
        avant = chemin.stat()
        _ecrire(chemin, recette)
        os.utime(chemin, ns=(avant.st_atime_ns, avant.st_mtime_ns))
    return recette


def supprimer(id_: str, dossier: Path | None = None) -> None:
    chemin = _chemin(id_, dossier)
    with _VERROU:
        try:
            chemin.unlink()
        except FileNotFoundError:
            raise RecetteIntrouvable("Recipe not found.") from None


def marquer_teste(id_: str, version: int, dossier: Path | None = None) -> bool:
    """Pose « testé en réel » si la recette n'a pas été enregistrée depuis le lancement (même version)."""
    with _VERROU:
        try:
            chemin = _chemin(id_, dossier)
            recette = _charger(chemin)
        except ErreurRecette:
            return False
        if recette.get("version") != version:
            return False
        recette["teste_reel"] = True
        recette["teste_version"] = version
        avant = chemin.stat()
        _ecrire(chemin, recette)
        os.utime(chemin, ns=(avant.st_atime_ns, avant.st_mtime_ns))   # pas une modification : la vue Live ne doit pas y sauter
    return True


def _longueur(chemin) -> float:
    try:
        return sum(math.dist(a, b) for a, b in zip(chemin, chemin[1:]))
    except (TypeError, ValueError):
        return 0.0


def _duree(recette: dict) -> float:
    r = recette.get("reglages") if isinstance(recette.get("reglages"), dict) else {}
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
        "modifie": str(recette.get("modifie", "")), "elements": recette["elements"], "piece": recette.get("piece"), "image_fond": recette.get("image_fond"),
        "description": recette.get("description", ""), "application": recette.get("application", ""),
        "produit": recette.get("produit", ""), "diametre_cordon_mm": recette.get("diametre_cordon_mm"),
        "tags": recette.get("tags", []), "videos": recette.get("videos", []), "dossier": recette.get("dossier", ""),
    }


def derniere(dossier: Path | None = None) -> dict | None:
    """Recette écrite le plus récemment (vue Live, sondée chaque seconde : un seul fichier est lu). Illisibles ignorés."""
    d = _dossier(dossier)
    if not d.is_dir():
        return None
    dates = []
    for f in d.glob("*.json"):
        try:
            dates.append((f.stat().st_mtime_ns, f))
        except OSError:                   # supprimé entre-temps
            continue
    for _, f in sorted(dates, reverse=True):
        try:
            with _VERROU:                 # Windows refuse de remplacer un fichier ouvert en lecture : pas pendant une écriture
                recette = _charger(f)
            json.dumps(recette, ensure_ascii=False, allow_nan=False).encode("utf-8")     # NaN, surrogate… : réponse impossible
        except (ErreurRecette, ValueError, RecursionError):
            continue
        return recette
    return None


def lister(dossier: Path | None = None) -> list[dict]:
    d = _dossier(dossier)
    if not d.is_dir():
        return []
    sortie = []
    for f in d.glob("*.json"):
        try:
            sortie.append(resume(_charger(f)))
        except Exception:                 # noqa: BLE001 — un fichier abîmé est ignoré, jamais une erreur 500
            continue
    sortie.sort(key=lambda r: r["modifie"], reverse=True)
    return sortie
