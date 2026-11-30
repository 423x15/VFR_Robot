"""Code PIN d'accès à la webapp (le robot est pilotable depuis tout appareil du réseau : il faut un verrou).

- Le PIN vient de la variable d'environnement `VFR_PIN` (4 à 12 chiffres). Absente ou vide : un PIN de 6 chiffres est
  GÉNÉRÉ au démarrage et affiché dans la console. `VFR_PIN=aucun` désactive le code (usage local uniquement).
- Connexion : POST /api/login {pin} -> cookie de session HttpOnly + SameSite=Strict (jeton aléatoire gardé en
  mémoire : un redémarrage du serveur déconnecte tout le monde).
- Anti force brute : 5 échecs en 15 minutes depuis la même adresse -> 429 (même avec le bon code).
- Ce n'est pas du chiffrement : en HTTP simple le PIN transite en clair sur le Wi-Fi. À n'utiliser que sur un réseau
  privé (téléphone en partage de connexion, routeur dédié).
"""
from __future__ import annotations

import secrets
import time

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel

COOKIE = "vfr_session"
MAX_ECHECS = 5
FENETRE_ECHECS_S = 15 * 60
PUBLIC = {"/login.html", "/api/login", "/style.css", "/favicon.ico"}
# Nouveau front : seul /app/public/ (page de code d'accès, styles, polices) est accessible sans session.
PUBLIC_PREFIXES = ("/app/public/",)
LOGIN_ANCIEN = "/login.html"
LOGIN_NOUVEAU = "/app/public/login.html"

PIN: str | None = None                      # None = désactivé
SESSIONS: set[str] = set()
ECHECS: dict[str, list[float]] = {}

router = APIRouter()


def choisir_pin(valeur: str | None) -> str | None:
    """Interprète `VFR_PIN` : 'aucun' -> None ; absent/vide -> PIN aléatoire à 6 chiffres ; sinon 4-12 chiffres."""
    if valeur is not None and valeur.strip().lower() in ("aucun", "none"):
        return None
    if not valeur or not valeur.strip():
        return f"{secrets.randbelow(1_000_000):06d}"
    v = valeur.strip()
    if not v.isdigit() or not 4 <= len(v) <= 12:
        raise ValueError("VFR_PIN must contain 4 to 12 digits (or “none” / “aucun” to disable the code)")
    return v


def initialiser(valeur_env: str | None) -> None:
    global PIN
    PIN = choisir_pin(valeur_env)
    SESSIONS.clear()
    ECHECS.clear()


def est_public(chemin: str) -> bool:
    if chemin in PUBLIC:
        return True
    # Un préfixe public ne s'applique qu'à un chemin « propre » : « /app/public/../js/x.js » serait normalisé plus
    # loin par le serveur de fichiers et contournerait le PIN.
    segments = chemin.split("/")[1:]
    if any(s in ("", ".", "..") for s in segments[:-1]) or segments[-1:] in ([".."], ["."]):
        return False
    return chemin.startswith(PUBLIC_PREFIXES)


def page_login(chemin: str) -> str:
    """Page de code d'accès vers laquelle renvoyer une page protégée (selon l'ancien ou le nouveau front)."""
    # « / » mène au nouveau front (redirection vers /app/) : sa page de code est donc la nouvelle.
    return LOGIN_NOUVEAU if chemin in ("/", "/app") or chemin.startswith("/app/") else LOGIN_ANCIEN


def actif() -> bool:
    return PIN is not None


def session_valide(jeton: str | None) -> bool:
    return bool(jeton) and any(secrets.compare_digest(jeton, s) for s in SESSIONS)


def _echecs_recents(ip: str, maintenant: float) -> list[float]:
    recents = [t for t in ECHECS.get(ip, []) if maintenant - t < FENETRE_ECHECS_S]
    ECHECS[ip] = recents
    return recents


class LoginBody(BaseModel):
    pin: str


@router.post("/login")
def login(body: LoginBody, request: Request, response: Response) -> dict:
    ip = request.client.host if request.client else "inconnue"
    maintenant = time.time()
    if len(_echecs_recents(ip, maintenant)) >= MAX_ECHECS:
        raise HTTPException(429, "too many attempts: try again in a few minutes")
    if PIN is None or not secrets.compare_digest(body.pin, PIN):
        ECHECS[ip].append(maintenant)
        raise HTTPException(401, "wrong code")
    ECHECS.pop(ip, None)
    jeton = secrets.token_urlsafe(32)
    SESSIONS.add(jeton)
    response.set_cookie(COOKIE, jeton, httponly=True, samesite="strict", path="/")
    return {"ok": True}


@router.post("/logout")
def logout(request: Request, response: Response) -> dict:
    SESSIONS.discard(request.cookies.get(COOKIE, ""))
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}
