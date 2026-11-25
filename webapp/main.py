"""Point d'entrée FastAPI — VFR Robot webapp."""
import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

sys.path.insert(0, str(Path(__file__).parent.parent / "banc-dosage"))

from api.doseur import router as doseur_router
from api.robot import router as robot_router
from api.config import router as config_router
from api.trajectoire import router as trajectoire_router
from api.diagnostic import router as diagnostic_router
from api.manuel import router as manuel_router
from api.calibration import router as calibration_router

app = FastAPI(title="VFR Robot", version="0.1.0")

app.include_router(doseur_router, prefix="/doseur", tags=["doseur"])
app.include_router(robot_router, prefix="/robot", tags=["robot"])
app.include_router(config_router, prefix="/api", tags=["config"])
app.include_router(trajectoire_router, prefix="/api", tags=["trajectoire"])

app.include_router(diagnostic_router, prefix="/api", tags=["diagnostic"])

app.include_router(manuel_router, tags=["manuel"])
app.include_router(calibration_router, prefix="/api", tags=["calibration"])

app.mount("/", StaticFiles(directory=str(Path(__file__).parent / "static"), html=True), name="static")
