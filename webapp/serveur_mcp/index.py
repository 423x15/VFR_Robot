"""Index d'embeddings local des recettes et recherche des plus proches par similarité cosinus.

Les recettes restent la source de vérité ; le fichier d'index est DÉRIVÉ et reconstructible (il est dans `webapp/data/`,
non versionné). Il se resynchronise paresseusement à chaque recherche : une recette saisie à la main dans l'interface est
donc trouvée sans passer par le MCP. Le texte embarqué ne contient jamais le nom de la recette (qui peut nommer un client).
Seules les recettes dont la `description` n'est pas vide sont indexées.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import tempfile
from pathlib import Path
from typing import Protocol

from serveur_mcp.erreurs import ErreurMCP
from services import recettes

DOSSIER_MODELES = Path(__file__).resolve().parent.parent / "data" / "modeles"

# Seuil calibré le 2026-12-09 avec MODELE_DEFAUT sur 6 descriptions et 7 demandes (anglais/français) : vraies correspondances
# 0,74 à 0,93 (0,58 à 0,80 d'une langue à l'autre), même application mais autre forme 0,43 à 0,66, sans rapport au plus 0,43.
# 0,6 garde les bonnes pistes ; Claude juge ensuite. Petit échantillon : à réviser avec de vraies recettes.
SEUIL_DEFAUT = 0.6
# Modèle multilingue léger (français/anglais), sans préfixe de requête ; disponibilité à confirmer avec fastembed.
MODELE_DEFAUT = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"


class Embedder(Protocol):
    nom: str

    def embarquer(self, textes: list[str]) -> list[list[float]]: ...


def texte_a_embarquer(recette: dict) -> str:
    morceaux = [recette.get("description", ""), recette.get("application", ""), recette.get("produit", ""),
                " ".join(t for t in recette.get("tags", []) if isinstance(t, str))]
    return " . ".join(m.strip() for m in morceaux if isinstance(m, str) and m.strip())


def empreinte(texte: str) -> str:
    return hashlib.sha256(texte.encode("utf-8")).hexdigest()


def cosinus(a: list[float], b: list[float]) -> float:
    if len(a) != len(b):
        return 0.0
    na, nb = math.sqrt(sum(x * x for x in a)), math.sqrt(sum(y * y for y in b))
    if na == 0 or nb == 0:
        return 0.0
    return sum(x * y for x, y in zip(a, b)) / (na * nb)


class Index:
    def __init__(self, dossier_recettes: Path, fichier: Path, embedder: Embedder):
        self.dossier = Path(dossier_recettes)
        self.fichier = Path(fichier)
        self.embedder = embedder

    def _lire(self) -> dict:
        vide = {"modele": self.embedder.nom, "recettes": {}}
        try:
            data = json.loads(self.fichier.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return vide
        if not (isinstance(data, dict) and data.get("modele") == self.embedder.nom and isinstance(data.get("recettes"), dict)):
            return vide                                      # autre modèle ou fichier abîmé : on reconstruit
        return data

    def _ecrire(self, data: dict) -> None:
        self.fichier.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=self.fichier.parent, suffix=".tmp", delete=False) as f:
            json.dump(data, f)
            tmp = f.name
        os.replace(tmp, self.fichier)

    def _textes(self) -> dict[str, str]:
        """id → texte à embarquer, pour les recettes lisibles qui ont une description."""
        sortie = {}
        if not self.dossier.is_dir():
            return sortie
        for f in sorted(self.dossier.glob("*.json")):
            try:
                r = recettes.lire(f.stem, self.dossier)
            except Exception:                                # noqa: BLE001 — un fichier abîmé est ignoré
                continue
            if isinstance(r.get("description"), str) and r["description"].strip():
                sortie[f.stem] = texte_a_embarquer(r)
        return sortie

    def synchroniser(self) -> None:
        ancien = self._lire()
        textes = self._textes()
        nouveau: dict[str, dict] = {}
        a_calculer: list[str] = []
        for id_, texte in textes.items():
            e = ancien["recettes"].get(id_)
            if isinstance(e, dict) and e.get("empreinte") == empreinte(texte) and isinstance(e.get("vecteur"), list):
                nouveau[id_] = e
            else:
                a_calculer.append(id_)
        if a_calculer:
            vecteurs = self.embedder.embarquer([textes[i] for i in a_calculer])
            for id_, v in zip(a_calculer, vecteurs):
                nouveau[id_] = {"empreinte": empreinte(textes[id_]), "vecteur": [float(x) for x in v]}
        if a_calculer or set(nouveau) != set(ancien["recettes"]) or not self.fichier.exists():
            self._ecrire({"modele": self.embedder.nom, "recettes": nouveau})

    def chercher(self, demande: str, n: int = 3, seuil: float = SEUIL_DEFAUT) -> list[dict]:
        if not isinstance(demande, str) or not demande.strip():
            return []
        self.synchroniser()
        base = self._lire()["recettes"]
        if not base:
            return []
        q = [float(x) for x in self.embedder.embarquer([demande.strip()])[0]]
        scores = [{"id": i, "score": cosinus(q, e["vecteur"])} for i, e in base.items()]
        scores = [s for s in scores if s["score"] >= seuil]
        scores.sort(key=lambda s: s["score"], reverse=True)
        return scores[:max(0, n)]


def embedder_fastembed(nom_modele: str = MODELE_DEFAUT) -> Embedder:
    try:
        from fastembed import TextEmbedding
    except ImportError:
        raise ErreurMCP("The embedding library is missing: pip install -r webapp/requirements-mcp.txt") from None
    # Le modèle (~220 Mo) va dans data/modeles (non versionné) : le dossier temporaire par défaut de fastembed est purgé par le système.
    modele = TextEmbedding(model_name=nom_modele, cache_dir=str(DOSSIER_MODELES))

    class _Fastembed:
        nom = nom_modele

        def embarquer(self, textes: list[str]) -> list[list[float]]:
            return [[float(x) for x in v] for v in modele.embed(textes)]

    return _Fastembed()


class EmbedderParesseux:
    """Ne charge le modèle (lourd) qu'à la première utilisation : le serveur démarre vite, une recherche paie le chargement."""

    def __init__(self, nom: str, fabrique):
        self.nom = nom
        self._fabrique = fabrique
        self._reel = None

    def embarquer(self, textes: list[str]) -> list[list[float]]:
        if self._reel is None:
            self._reel = self._fabrique()
        return self._reel.embarquer(textes)
