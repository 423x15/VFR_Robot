"""Point d'entrée FastAPI — VFR Robot webapp."""
import logging
import os
import sys
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

sys.path.insert(0, str(Path(__file__).parent.parent / "banc-dosage"))

from api.doseur import router as doseur_router
from api.robot import router as robot_router
from api.config import router as config_router
from api.trajectoire import router as trajectoire_router
from api.diagnostic import router as diagnostic_router
from api.manuel import router as manuel_router
from api.securite import origine_autorisee
from api import auth
from api.calibration import router as calibration_router
from api.etat import router as etat_router
from api.recettes import router as recettes_router
from api.piece import router as piece_router
from api.aiguille import router as aiguille_router
from api import banniere

app = FastAPI(title="VFR Robot", version="0.1.0")


class _SansSondage(logging.Filter):
    """L'interface interroge GET /api/etat (et la vue Live la dernière recette) chaque seconde : on ne les garde pas
    dans les logs d'accès (les vraies erreurs et les autres requêtes restent visibles)."""
    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        if "/api/etat" in message or "/api/recettes/derniere" in message:
            return False
        return not banniere.est_bruit_de_login(message)


logging.getLogger("uvicorn.access").addFilter(_SansSondage())

auth.initialiser(os.environ.get("VFR_PIN"))
if auth.actif():
    banniere.afficher(auth.PIN)
else:
    print("\n!!! VFR_PIN=none: NO access code (local use only) !!!\n", flush=True)

@app.middleware("http")
async def exiger_pin(request: Request, call_next):
    """Sans session valide : pages -> redirection vers la page de code, API -> 401 (voir api/auth.py)."""
    chemin = request.url.path
    if auth.actif() and not auth.est_public(chemin) and not auth.session_valide(request.cookies.get(auth.COOKIE)):
        if chemin in ("/", "/app") or chemin.endswith(("/", ".html")):
            return RedirectResponse(auth.LOGIN_PAGE, status_code=303)
        return JSONResponse({"detail": "PIN code required: sign in at /app/public/login.html"}, status_code=401)
    return await call_next(request)


@app.middleware("http")
async def refuser_ecritures_inter_sites(request: Request, call_next):
    """Les requêtes d'écriture venant d'une autre origine web sont refusées (voir api/securite.py)."""
    if request.method not in ("GET", "HEAD", "OPTIONS") and not origine_autorisee(
            request.headers.get("origin"), request.headers.get("host")):
        return JSONResponse({"detail": "origin refused: request from another web page"}, status_code=403)
    return await call_next(request)


@app.middleware("http")
async def revalider_le_front(request: Request, call_next):
    """Le nouveau front (/app/) est des modules JS sans build ni nom versionné : sans en-tête de cache, le navigateur
    garde d'anciens modules après une mise à jour (page blanche). `no-cache` = revalider à chaque chargement (304)."""
    reponse = await call_next(request)
    if request.url.path.startswith("/app/") or request.url.path == "/app":
        reponse.headers["Cache-Control"] = "no-cache"
    return reponse


app.include_router(auth.router, prefix="/api", tags=["auth"])
app.include_router(doseur_router, prefix="/doseur", tags=["doseur"])
app.include_router(robot_router, prefix="/robot", tags=["robot"])
app.include_router(config_router, prefix="/api", tags=["config"])
app.include_router(trajectoire_router, prefix="/api", tags=["trajectoire"])

app.include_router(diagnostic_router, prefix="/api", tags=["diagnostic"])

app.include_router(manuel_router, tags=["manuel"])
app.include_router(calibration_router, prefix="/api", tags=["calibration"])
app.include_router(etat_router, prefix="/api", tags=["etat"])
app.include_router(recettes_router, prefix="/api", tags=["recettes"])
app.include_router(piece_router, prefix="/api", tags=["piece"])
app.include_router(aiguille_router, prefix="/api", tags=["aiguille"])

@app.get("/", include_in_schema=False)
async def accueil():
    """L'adresse de base ouvre le front."""
    return RedirectResponse("/app/", status_code=307)


# Front (JS natif, sans build).
app.mount("/app", StaticFiles(directory=str(Path(__file__).parent / "front"), html=True), name="front")
