"""Point d'entrée FastAPI — VFR Robot webapp."""
import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

sys.path.insert(0, str(Path(__file__).parent.parent / "banc-dosage"))
sys.path.insert(0, str(Path(__file__).parent.parent / "robot-janome"))

from api.doseur import router as doseur_router
from api.robot import router as robot_router

app = FastAPI(title="VFR Robot", version="0.1.0")

app.include_router(doseur_router, prefix="/doseur", tags=["doseur"])
app.include_router(robot_router, prefix="/robot", tags=["robot"])

app.mount("/", StaticFiles(directory="static", html=True), name="static")
