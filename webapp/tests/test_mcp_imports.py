"""Garde-fou : le paquet serveur_mcp n'a aucun chemin vers le robot, le doseur, l'API ni le réseau."""
import ast
import subprocess
import sys
from pathlib import Path

WEBAPP = Path(__file__).resolve().parent.parent
PAQUET = WEBAPP / "serveur_mcp"
INTERDITS = ("api", "banc", "janome", "services.robot", "services.doseur", "services.trajectoire", "services.manuel",
             "services.preparation", "services.defaut", "services.diagnostic",
             "socket", "serial", "http", "urllib", "requests", "httpx")


def _interdit(nom: str) -> bool:
    return any(nom == p or nom.startswith(p + ".") for p in INTERDITS)


def _imports(fichier: Path):
    arbre = ast.parse(fichier.read_text(encoding="utf-8"))
    for n in ast.walk(arbre):
        if isinstance(n, ast.Import):
            for a in n.names:
                yield a.name
        elif isinstance(n, ast.ImportFrom) and n.module and n.level == 0:
            yield n.module
            for a in n.names:                     # « from services import robot » doit aussi être vu
                yield f"{n.module}.{a.name}"


def test_paquet_sans_import_materiel():
    fautifs = [(f.name, m) for f in PAQUET.rglob("*.py") for m in _imports(f) if _interdit(m)]
    assert fautifs == []


def test_import_dynamique_sans_materiel():
    code = (
        "import importlib, pkgutil, sys\n"
        "import serveur_mcp\n"
        "for m in pkgutil.iter_modules(serveur_mcp.__path__):\n"
        "    if m.name == 'serveur':\n"
        "        try:\n"
        "            importlib.import_module('serveur_mcp.serveur')\n"
        "        except ModuleNotFoundError as e:\n"
        "            if e.name != 'mcp' and not (e.name or '').startswith('mcp.'): raise\n"
        "    else:\n"
        "        importlib.import_module('serveur_mcp.' + m.name)\n"
        "interdits = ('api', 'banc', 'serial', 'socket_', 'services.robot', 'services.doseur', 'services.trajectoire',\n"
        "             'services.manuel', 'services.preparation', 'services.defaut', 'services.diagnostic')\n"
        "bad = [n for n in sys.modules if n in interdits or any(n.startswith(p + '.') for p in interdits)]\n"
        "assert not bad, bad\n"
    )
    r = subprocess.run([sys.executable, "-I", "-c", f"import sys; sys.path.insert(0, {str(WEBAPP)!r})\n" + code],
                       capture_output=True, text=True, cwd=WEBAPP)
    assert r.returncode == 0, r.stderr
