"""Routes FastAPI : exécution cordon + SSE.

POST /api/execution    — lance la liste d'éléments de l'Atelier en tâche de fond
POST /api/stop         — arrêt d'urgence
GET  /api/events       — flux SSE du cordon en cours
GET  /api/statut       — état courant (en_cours, robot)
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import sys
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Annotated, Any, Literal, Union

from fastapi import APIRouter, BackgroundTasks, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

router = APIRouter()

# ------------------------------------------------------------------ état global

_en_cours: bool = False
_fil_actif = threading.Event()          # vrai tant que le fil d'exécution tourne (peut survivre à ARRÊT quelques secondes)
_verrou_lancement = threading.Lock()   # un seul lancement à la fois (double clic, deux onglets)
_arrets = 0                            # compte les ARRÊT : un lancement encore en préparation est alors annulé
_jeton = 0                             # identifie l'exécution courante : un ancien fil ne touche plus à l'état d'une nouvelle
_stop_event: threading.Event = threading.Event()
_loop: asyncio.AbstractEventLoop | None = None
_queue: asyncio.Queue = asyncio.Queue()

_robot = None
_doseur = None
_essai_reussi: str | None = None        # signature du dernier essai à blanc réussi sur pièce (oubliée au redémarrage)
_connexion = 0                          # compte les connexions du robot / du doseur


def oublier_essai() -> None:
    """Le dernier essai à blanc sur pièce ne vaut plus (nouvelle aiguille)."""
    global _essai_reussi
    _essai_reussi = None


def init_services(robot=None, doseur=None) -> None:
    """Injecte le service robot et/ou doseur (appelé par /robot/connecter et /doseur/connecter).
    Un argument None laisse le service déjà en place."""
    global _robot, _doseur, _essai_reussi, _connexion
    if robot is not None or doseur is not None:          # nouvelle liaison : l'essai à blanc ne vaut plus
        _essai_reussi, _connexion = None, _connexion + 1
    if robot is not None:
        _robot = robot
        robot.trace_en_cours = execution_active
    if doseur is not None:
        _doseur = doseur


def execution_active() -> bool:
    """Vrai pendant une exécution, y compris après ARRÊT tant que son fil n'est pas terminé (`_en_cours` retombe tout
    de suite, mais le robot peut mettre quelques secondes à répondre à R4)."""
    return _en_cours or _fil_actif.is_set()


def refuser_pendant_execution() -> None:
    if execution_active():
        raise HTTPException(409, "A path is running (or the robot is still stopping): press STOP and wait.")


@contextmanager
def verrou_lancement():
    """Le verrou unique de « qui pilote le matériel » : lancement d'un tracé, remplacement d'une liaison, doseur manuel.
    Non réentrant. ARRÊT ne le prend jamais."""
    with _verrou_lancement:
        yield


@contextmanager
def liaisons_au_repos():
    """Pour les routes qui remplaceraient une liaison ou piloteraient le doseur à côté du tracé : vérifie qu'aucune
    exécution ne tourne ET empêche qu'il en démarre une avant la fin du bloc. Jamais sur une route d'arrêt."""
    with verrou_lancement():
        refuser_pendant_execution()
        yield


# ------------------------------------------------------------------ modèles

class ElementCordon(BaseModel):
    type: Literal["cordon"]
    points: list[tuple[float, float]]            # repère du plateau (mm)
    tensions: list[float]                        # une tension (V) par point, calculée par l'interface
    vitesse_mm_s: float
    z_depot_mm: float | None = None              # ancien mode à Z absolus (tests, outils) ; sinon `hauteur_mm`
    z_mm: list[float] | None = None              # Z variable : un Z (mm) par point ; absent = Z constant `z_depot_mm`
    hauteur_mm: float | None = Field(None, ge=0.2, le=100)          # écart pointe-surface (mode hauteurs)
    hauteurs_mm: list[Annotated[float, Field(ge=0.2, le=100)]] | None = None   # un écart par point
    chemin_exact: bool = False                   # passe de remplissage : exécutée telle quelle (ni ré-échantillonnée ni lissée)
    numero: int | None = Field(None, ge=1)       # numéro de la forme dans la liste (messages) ; absent = rang dans la requête


class ElementPoint(BaseModel):
    type: Literal["point"]
    x: float
    y: float
    duree_s: float
    debit_v: float
    z_depot_mm: float | None = None
    hauteur_mm: float | None = Field(None, ge=0.2, le=100)
    numero: int | None = Field(None, ge=1)


class PoseBody(BaseModel):
    u: float = Field(ge=-2000, le=2000)
    v: float = Field(ge=-2000, le=2000)
    angle_deg: float = Field(ge=-360, le=360)


class PieceProjet(BaseModel):
    id: str
    nom: str = ""
    pose: PoseBody
    z0: float | None = None                       # Z enregistré au-dessus du point le plus haut ; None = pas confirmé
    marge: float = Field(5.0, ge=1.0, le=50.0)    # écart des déplacements au-dessus du point le plus haut
    aiguille: str | None = None                   # empreinte de l'aiguille en place quand `z0` a été enregistré


class ExecutionBody(BaseModel):
    elements: list[Annotated[Union[ElementCordon, ElementPoint], Field(discriminator="type")]] = Field(min_length=1)
    z_deplacement_mm: float | None = None        # ancien mode à Z absolus
    hauteur_deplacement_mm: float | None = Field(None, ge=0.5, le=100)   # mode hauteurs : au-dessus du point le plus haut
    epaisseur_mm: float = Field(0.0, ge=0.0, le=100)                     # pièce plate sans STL (boîte, cale, papier)
    piece: PieceProjet | None = None             # pièce posée : les Z du client sont ignorés, le serveur les calcule
    pre_dosage_s: float | None = Field(None, ge=0.0, le=2.0)   # latence du dosage de la recette (sinon celle du matériau / de la config)
    sans_dosage: bool = False                    # essai à blanc : mêmes mouvements, aucun dosage
    recette_version: int | None = None           # version de la recette que l'Atelier a sous les yeux (doit être celle du disque)
    recette_id: str | None = None                # recette enregistrée dont c'est le Lancer (statut « testé en réel »)


# ------------------------------------------------------------------ routes

class AllerABody(BaseModel):
    u: float                                        # point du plateau (mm), même repère que le dessin
    v: float
    z_deplacement_mm: float | None = None           # hauteur de déplacement (celle de la recette) ; sinon celle de la config
    hauteur_mm: float | None = Field(None, ge=0.2, le=100)   # au-dessus de la surface (plateau + épaisseur) : prime sur Z
    hauteur_deplacement_mm: float | None = Field(None, ge=0.5, le=100)   # hauteur de déplacement du projet (comme au Lancer)
    epaisseur_mm: float = Field(0.0, ge=0.0, le=100)
    piece: PieceProjet | None = None                        # surface = la pièce STL au point (l'épaisseur est ignorée)


@router.post("/aller-a")
def aller_a(body: AllerABody):
    """Amène la pointe au-dessus d'un point du plateau, à Z de déplacement (Go here). Le robot bouge, lentement ; refusé
    (rien ne bouge) si le robot n'est pas armé / prêt, si le plateau n'est pas calibré ou si la cible sort du plateau."""
    from services.config import read_config
    from services.trajectoire import _repere

    if _robot is None:
        raise HTTPException(503, "Robot must be connected (Bench screen, Start-up).")
    try:
        _robot.verifier_pret_a_tracer()
    except PermissionError as e:
        raise HTTPException(403, str(e))
    except RuntimeError as e:
        raise HTTPException(409, str(e))
    cfg = read_config()
    if not cfg.get("calibration"):
        raise HTTPException(422, "table not calibrated: calibrate (Bench screen) first")
    course = cfg.get("limites_robot") or {"x": [0, 300], "y": [0, 320], "z": [0, 100]}
    zmin, zmax = course.get("z", [0, 100])
    z = body.z_deplacement_mm if body.z_deplacement_mm is not None else cfg.get("z_deplacement_mm", 0.0)
    if body.hauteur_mm is not None:
        from services.plateau import z_plateau
        sol = z_plateau(cfg["calibration"], body.u, body.v)
        if sol is None:
            raise HTTPException(422, "Measure the table zero first (Bench › Calibration).")
        z = sol - (_surface(body.u, body.v, body.epaisseur_mm, body.piece, cfg) + body.hauteur_mm)
        if body.piece is not None:                   # même contrôle de collision (aiguille, cône, corps) qu'au Lancer
            _refuser_collision(body.u, body.v, body.hauteur_mm, body.piece, cfg)
        _exiger_au_dessus(cfg, body.u, body.v)       # descente verticale seulement : jamais de trajet latéral à la hauteur de dépôt
    elif body.hauteur_deplacement_mm is not None:            # même Z de déplacement qu'au Lancer : au-dessus du point le plus haut
        from services.hauteurs import z_deplacement
        if not cfg["calibration"].get("plan_z"):
            raise HTTPException(422, "Measure the table zero first (Bench › Calibration).")
        if body.piece is not None:
            from api.piece import charger_relief
            base = charger_relief(body.piece.id, body.piece.pose.model_dump()).hauteur_max
        else:
            base = body.epaisseur_mm
        try:
            z = z_deplacement(cfg["calibration"], base, body.hauteur_deplacement_mm, cfg)
        except ValueError as e:
            raise HTTPException(422, str(e))
    if not (isinstance(z, (int, float)) and zmin <= z <= zmax):
        raise HTTPException(422, f"invalid travel Z ({z!r}): must be between {zmin} and {zmax} mm")
    points, _, erreur = _repere(cfg, [(body.u, body.v)])
    if erreur:
        raise HTTPException(422, erreur)
    x, y = points[0]
    from services.plateau import plancher
    if float(z) > plancher(cfg, x, y) + 1e-6:
        raise HTTPException(422, f"Z {float(z):.2f} mm is below the table here (table zero at Z {plancher(cfg, x, y):.2f} mm)")
    try:
        _robot.aller_au_dessus(x, y, float(z), float(cfg.get("vitesse_approche_mm_s", 30.0)))
    except PermissionError as e:
        raise HTTPException(403, str(e))
    except RuntimeError as e:
        raise HTTPException(409, str(e))
    return {"ok": True}


def _exiger_au_dessus(cfg: dict, u: float, v: float) -> None:
    """Le robot doit déjà être au-dessus du point (à 1 mm près) : on descend à la verticale, jamais en biais près de la surface."""
    from services.calibration import robot_vers_canvas
    pos = _robot.position()
    if pos.get("perime") or not all(isinstance(pos.get(k), (int, float)) for k in ("x_mm", "y_mm")):
        raise HTTPException(409, "Robot position unreadable: wait for the robot to stop, then try again.")
    pu, pv = robot_vers_canvas(cfg["calibration"], pos["x_mm"], pos["y_mm"])
    if abs(pu - u) > 1.0 or abs(pv - v) > 1.0:
        raise HTTPException(409, "Go above the point at travel height first: the tip only goes down vertically.")


def _refuser_collision(u: float, v: float, hauteur_mm: float, piece, cfg: dict) -> None:
    """Descente sur une pièce (« Check with robot ») : HTTPException 422 si l'aiguille, le cône ou le corps du doseur toucherait
    la pièce à cette hauteur — le contrôle `profil` du Lancer, appliqué au seul point visé."""
    from api.piece import charger_relief
    from services.aiguille import depuis_config
    from services.trajectoire_relief import profil
    relief = charger_relief(piece.id, piece.pose.model_dump())
    _, refus, _ = profil([(u, v)], relief, depuis_config(cfg)[0], [hauteur_mm])
    if refus:
        raise HTTPException(422, f"Not going down: {refus[0]['raison']} at {hauteur_mm:.1f} mm. Raise the dispense height.")


def _surface(u: float, v: float, epaisseur_mm: float, piece, cfg: dict) -> float:
    """Hauteur de la surface au point (u, v) au-dessus du plateau : la pièce STL vue par la pointe, sinon l'épaisseur."""
    if piece is None:
        return epaisseur_mm
    from api.piece import charger_relief
    from services.aiguille import depuis_config
    relief = charger_relief(piece.id, piece.pose.model_dump())
    return relief.hauteur(u, v, depuis_config(cfg)[0].rayon_pointe)


class HauteurPointeBody(BaseModel):
    epaisseur_mm: float = Field(0.0, ge=0.0, le=100)
    piece: PieceProjet | None = None


@router.post("/hauteur-pointe")
def hauteur_pointe(body: HauteurPointeBody) -> dict:
    """Écart actuel de la pointe au-dessus de la surface (plateau + épaisseur, ou pièce) au point où se trouve le robot."""
    from services.config import read_config
    from services.calibration import robot_vers_canvas
    from services.plateau import z_plateau

    if _robot is None:
        raise HTTPException(503, "Robot must be connected (Bench screen, Start-up).")
    cfg = read_config()
    calib = cfg.get("calibration")
    if not calib or not calib.get("plan_z"):
        raise HTTPException(422, "Measure the table zero first (Bench › Calibration).")
    pos = _robot.position()
    if pos.get("perime") or not all(isinstance(pos.get(k), (int, float)) for k in ("x_mm", "y_mm", "z_mm")):
        raise HTTPException(409, "Robot position unreadable: wait for the robot to stop, then try again.")
    u, v = robot_vers_canvas(calib, pos["x_mm"], pos["y_mm"])
    h = z_plateau(calib, u, v) - pos["z_mm"] - _surface(u, v, body.epaisseur_mm, body.piece, cfg)
    return {"u": u, "v": v, "hauteur_mm": round(h, 2)}


@router.post("/execution")
def lancer_execution(body: ExecutionBody, background_tasks: BackgroundTasks):
    """Exécute la liste d'éléments de l'Atelier (cordons et points). Tout est vérifié AVANT le premier mouvement."""
    arrets_vus = _arrets                                # lu AVANT d'attendre le verrou
    with verrou_lancement():                            # vérifications et prise de l'état d'un seul tenant
        return _verifier_et_lancer(body, background_tasks, arrets_vus)


def _verifier_et_lancer(body: ExecutionBody, background_tasks: BackgroundTasks, arrets_vus: int) -> dict:
    """À appeler sous `verrou_lancement()`."""
    global _en_cours, _stop_event, _queue, _jeton
    from services.config import read_config
    from services.trajectoire import valider_projet

    if _robot is None or _doseur is None:
        raise HTTPException(503, "Robot and dispenser must be connected (Bench screen, Start-up).")
    try:
        _robot.verifier_pret_a_tracer()                 # armé, libre (ni action de fond, ni JOG), en standby
    except PermissionError as e:
        raise HTTPException(403, str(e))
    except RuntimeError as e:
        raise HTTPException(409, str(e))
    if getattr(_doseur, "dosage_en_cours", False):
        raise HTTPException(409, "Manual dispensing is in progress: stop it before running.")
    cfg = read_config()
    if body.pre_dosage_s is not None:                   # la recette ouverte prime sur le réglage du Banc
        cfg = {**cfg, "pre_dosage_s": body.pre_dosage_s,
               "materiau": {**cfg.get("materiau", {}), "pre_dosage_s": body.pre_dosage_s}}
    elements = [e.model_dump(exclude_none=True) for e in body.elements]
    z_deplacement, essai = body.z_deplacement_mm, None
    if body.hauteur_deplacement_mm is not None:         # mode hauteurs : le serveur calcule tous les Z
        elements, z_deplacement = _convertir_hauteurs(body, elements, cfg)
        if body.piece is not None:
            essai = _signature(body, cfg)
    elif body.piece is not None:
        elements, z_deplacement = _preparer_sur_piece(body, elements, cfg)
        essai = _signature(body, cfg)
    elif z_deplacement is None or any("z_depot_mm" not in e for e in elements):
        raise HTTPException(422, "give the heights (hauteur_deplacement_mm, hauteur_mm) or the absolute Z of every element")
    erreur = valider_projet(elements, z_deplacement, cfg)
    if erreur:
        raise HTTPException(422, erreur)
    if essai and not body.sans_dosage and essai != _essai_reussi:
        raise HTTPException(409, "Run a successful dry run of this drawing first.")
    if _en_cours:
        raise HTTPException(409, "A run is already in progress. Send POST /api/stop first.")
    if _fil_actif.is_set():
        raise HTTPException(409, "Stop in progress: the robot is still stopping, wait a few seconds before running again.")
    arret = threading.Event()
    _stop_event = arret                                 # publié AVANT le test : un ARRÊT ultérieur vise ce lancement
    if _arrets != arrets_vus:
        raise HTTPException(409, "STOP was pressed while the run was being prepared: nothing started.")
    _jeton += 1
    jeton = _jeton
    _queue = asyncio.Queue()
    _en_cours = True
    _fil_actif.set()
    recette = _recette_a_marquer(body)
    background_tasks.add_task(_executer_projet_en_fond, elements, z_deplacement, body.sans_dosage, cfg, jeton, arret, recette,
                              essai if body.sans_dosage else None)
    return {"ok": True}


def _convertir_hauteurs(body: ExecutionBody, elements: list[dict], cfg: dict) -> tuple[list[dict], float]:
    """Mode hauteurs : Z de chaque point = zéro du plateau - (surface + hauteur). HTTPException (rien ne bouge) sinon."""
    from services.hauteurs import vers_absolu

    if any("hauteur_mm" not in e for e in elements):
        raise HTTPException(422, "every element needs a dispense height (hauteur_mm)")
    try:
        if body.piece is None:
            return vers_absolu(elements, body.hauteur_deplacement_mm, body.epaisseur_mm, cfg)
        from api.piece import charger_relief
        from services.aiguille import depuis_config
        from services.trajectoire_relief import preparer_hauteurs
        if _en_cours or _fil_actif.is_set():
            raise HTTPException(409, "A run is already in progress (or the robot is still stopping).")
        if not depuis_config(cfg)[1]:
            raise HTTPException(422, "Set your needle first (Bench › Needle).")
        relief = charger_relief(body.piece.id, body.piece.pose.model_dump())
        prets, z_deplacement, refus = preparer_hauteurs(elements, relief, cfg, body.hauteur_deplacement_mm)
    except ValueError as e:
        raise HTTPException(422, str(e))
    if refus:
        from services.trajectoire import numero_de
        r = refus[0]
        raise HTTPException(422, f"element {numero_de(elements[r['element'] - 1], r['element'])}: {r['raison']} (at {r['u']:.0f}, {r['v']:.0f} mm on the table)")
    return prets, z_deplacement


def _preparer_sur_piece(body: ExecutionBody, elements: list[dict], cfg: dict) -> tuple[list[dict], float]:
    """Éléments à Z calculé sur la pièce et Z de déplacement ; HTTPException (rien ne bouge) sinon."""
    from api.piece import charger_relief
    from services.aiguille import depuis_config, empreinte
    from services.trajectoire_relief import preparer

    if _en_cours or _fil_actif.is_set():
        raise HTTPException(409, "A run is already in progress (or the robot is still stopping).")
    forme, enregistree = depuis_config(cfg)
    if not enregistree:
        raise HTTPException(422, "Set your needle first (Bench › Needle).")
    if body.piece.z0 is None:
        raise HTTPException(422, "Set the part height first.")
    if body.piece.aiguille != empreinte(forme):
        raise HTTPException(422, "The needle changed since the part height was set: set the height again.")
    relief = charger_relief(body.piece.id, body.piece.pose.model_dump())
    prets, z_deplacement, refus = preparer(elements, relief, body.piece.z0, body.piece.marge, cfg)
    if refus:
        from services.trajectoire import numero_de
        r = refus[0]
        raise HTTPException(422, f"element {numero_de(elements[r['element'] - 1], r['element'])}: {r['raison']} (at {r['u']:.0f}, {r['v']:.0f} mm on the table)")
    return prets, z_deplacement


def _signature(body: ExecutionBody, cfg: dict) -> str:
    """Empreinte de ce qui fait bouger et doser (hors Z du client, ignorés) : un essai à blanc ne vaut que pour elle."""
    contenu = {"elements": [e.model_dump(exclude={"z_depot_mm", "z_mm"}) for e in body.elements],
               "piece": body.piece.model_dump(), "connexion": _connexion,
               "hauteurs": [body.hauteur_deplacement_mm, body.epaisseur_mm],
               # ce qui change la position réelle du robot pour un même dessin
               "banc": {k: cfg.get(k) for k in ("calibration", "limites_robot", "inverser_x", "inverser_y", "trace_continu_m7",
                                                "simplification_tolerance_mm", "aiguille")}}
    return hashlib.sha256(json.dumps(contenu, sort_keys=True).encode()).hexdigest()


def _recette_a_marquer(body: ExecutionBody) -> tuple[str, int] | None:
    """(id, version) de la recette à marquer « testée en réel » si ce Lancer réussit ; None si rien à marquer
    (essai à blanc, robot simulé, recette absente ou illisible). Jamais d'effet sur l'exécution elle-même."""
    if (not body.recette_id or body.recette_version is None or body.sans_dosage
            or getattr(_robot, "simule", False) or getattr(_doseur, "simule", False)):
        return None
    try:
        from services import recettes
        version = int(recettes.lire(body.recette_id)["version"])
        return (body.recette_id, version) if version == body.recette_version else None
    except Exception:
        return None


def _executer_projet_en_fond(elements: list[dict], z_deplacement_mm: float, sans_dosage: bool, cfg: dict,
                             jeton: int, arret: threading.Event, recette: tuple[str, int] | None = None,
                             essai: str | None = None) -> None:
    from services.trajectoire import executer_projet

    def emettre(evt: dict) -> None:
        if jeton == _jeton:                              # un ancien fil ne parle plus dans la file d'une nouvelle exécution
            _put_event(evt)

    def terminer(evt: dict) -> None:
        global _en_cours
        if jeton == _jeton:
            _en_cours = False
        emettre(evt)

    def fin() -> None:
        global _essai_reussi
        if essai and not arret.is_set():                # essai à blanc d'un projet sur pièce mené au bout
            _essai_reussi = essai
        if recette and not arret.is_set():              # fin réussie d'un Lancer réel, sans ARRÊT
            try:
                from services import recettes
                recettes.marquer_teste(*recette)
            except Exception:
                pass
        terminer({"type": "fin"})

    try:
        executer_projet(
            elements, z_deplacement_mm, _robot, _doseur, cfg,
            on_element=lambda i, n, kind: emettre({"type": "element", "index": i, "total": n, "kind": kind}),
            on_position=lambda x, y: emettre({"type": "pos", "x": x, "y": y}),
            on_fin=fin,
            on_erreur=lambda msg: terminer({"type": "erreur", "msg": msg}),
            stop_event=arret, sans_dosage=sans_dosage)
    except Exception as exc:                      # filet : l'état « en cours » ne doit jamais rester bloqué
        try:
            _doseur.arret_urgence()
        except Exception:
            pass
        terminer({"type": "erreur", "msg": f"run interrupted: {exc}"})
    finally:
        _fil_actif.clear()


def _put_event(evt: dict) -> None:
    try:
        if _loop is not None:
            asyncio.run_coroutine_threadsafe(_queue.put(evt), _loop)
        else:                                  # aucun client SSE depuis le démarrage : on garde l'événement dans la file
            _queue.put_nowait(evt)
    except Exception:
        pass


@router.post("/stop")
def stop():
    global _en_cours, _arrets
    _arrets += 1                                 # avant de lever l'événement (voir _verifier_et_lancer)
    etait_en_cours = _en_cours
    from services.manuel import arreter_tous
    arreter_tous()                               # pilotage manuel (JOG, dosage maintenu) : M6 + doseur coupé
    _stop_event.set()
    _en_cours = False
    if _doseur is not None:                      # le dosage s'arrête tout de suite
        try:
            _doseur.arret_urgence()
        except Exception:
            pass
    if _robot is not None:                       # R4 dans un thread : la requête HTTP ne l'attend pas
        threading.Thread(target=_robot.arret_urgence, daemon=True, name="arret-r4").start()
    if etait_en_cours:
        _put_event({"type": "erreur", "msg": "emergency stop"})
    return {"ok": True}


@router.get("/events")
async def events():
    global _loop
    _loop = asyncio.get_running_loop()

    async def generator():
        while True:
            try:
                evt: dict = await asyncio.wait_for(_queue.get(), timeout=60.0)
            except asyncio.TimeoutError:
                break
            yield f"data: {json.dumps(evt)}\n\n"
            if evt.get("type") in ("fin", "erreur"):
                break

    return StreamingResponse(
        generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/armer")
def armer():
    """Autorise les mouvements robot (hardware). Doit être appelé explicitement par l'opérateur."""
    if _robot is None:
        raise HTTPException(503, "Robot service not initialised.")
    _robot.armer()
    return {"ok": True, "arme": True}


@router.post("/desarmer")
def desarmer():
    if _robot is None:
        raise HTTPException(503, "Robot service not initialised.")
    _robot.desarmer()
    return {"ok": True, "arme": False}


@router.get("/robot/position")
def robot_position():
    if _robot is None:
        raise HTTPException(503, "Robot service not initialised.")
    return _robot.position()


@router.get("/statut")
def statut() -> dict[str, Any]:
    robot_statut = None
    if _robot is not None:
        try:
            robot_statut = _robot.statut()
        except Exception:
            pass
    return {"en_cours": _en_cours, "robot": robot_statut}
