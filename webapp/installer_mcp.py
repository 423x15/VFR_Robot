"""Installation du serveur MCP « recettes » dans Claude (Windows, macOS, Linux), sans rien éditer à la main.

    python installer_mcp.py            enregistre le serveur dans Claude Code et dans l'app Claude, puis le démarre pour de vrai
    python installer_mcp.py --check    ne change rien : vérifie seulement que le serveur démarre

Lancé par `Lancer-MCP-VFR.bat` / `.command` avec le Python de leur environnement. Il écrit seulement dans les fichiers de
configuration de Claude (une copie `.vfr-sauvegarde` est gardée) et n'ouvre aucune connexion réseau.
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import os
import platform
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

NOM_SERVEUR = "vfr-recettes"
MODULES = ("mcp", "fastembed", "manifold3d", "PIL")
SUFFIXE_SAUVEGARDE = ".vfr-sauvegarde"


class ErreurInstallation(Exception):
    """Message destiné à l'utilisateur : dit ce qui ne va pas et quoi faire."""


@dataclass(frozen=True)
class Cible:
    nom: str
    chemin: Path
    bloc_type: bool = False          # Claude Code demande "type": "stdio" ; l'app Claude s'en passe


@dataclass(frozen=True)
class Resultat:
    nom: str
    chemin: Path
    ok: bool
    detail: str = ""


def bloc_serveur(racine: Path, python: str | None = None) -> dict:
    return {"command": python or sys.executable, "args": ["-m", "serveur_mcp"],
            "env": {"PYTHONPATH": str(Path(racine) / "webapp")}}


def cibles(home: Path | None = None, systeme: str | None = None, env: dict | None = None) -> list[Cible]:
    home = Path(home) if home else Path.home()
    systeme = systeme or platform.system()
    env = os.environ if env is None else env
    sortie = [Cible("Claude Code", home / ".claude.json", bloc_type=True)]
    nom = "claude_desktop_config.json"
    if systeme == "Windows":
        roaming = Path(env.get("APPDATA") or home / "AppData" / "Roaming")
        local = Path(env.get("LOCALAPPDATA") or home / "AppData" / "Local")
        sortie.append(Cible("Claude desktop app", roaming / "Claude" / nom))
        # Version du Microsoft Store : le dossier de l'app est virtualisé sous Packages\Claude_*
        for dossier in sorted((local / "Packages").glob("Claude_*/LocalCache/Roaming/Claude")):
            sortie.append(Cible("Claude desktop app", dossier / nom))
        # Autre emplacement constaté sur un PC : %LOCALAPPDATA%\\Claude-Data\\<paquet>\\ (seulement s'il contient déjà la config)
        for fichier in sorted((local / "Claude-Data").glob("*/" + nom)):
            sortie.append(Cible("Claude desktop app", fichier))
    elif systeme == "Darwin":
        sortie.append(Cible("Claude desktop app", home / "Library" / "Application Support" / "Claude" / nom))
    else:
        sortie.append(Cible("Claude desktop app", Path(env.get("XDG_CONFIG_HOME") or home / ".config") / "Claude" / nom))
    return sortie


def enregistrer(chemin: Path, bloc: dict, bloc_type: bool = False) -> None:
    """Ajoute (ou remplace) notre serveur dans un fichier de configuration de Claude, en gardant tout le reste."""
    chemin = Path(chemin)
    donnees: dict = {}
    if chemin.exists():
        brut = chemin.read_text(encoding="utf-8-sig")
        if brut.strip():
            try:
                donnees = json.loads(brut)
            except json.JSONDecodeError as e:
                raise ErreurInstallation(f"{chemin} is not valid JSON ({e.msg}, line {e.lineno}): left untouched. "
                                         "Fix or delete that file, then run this again.") from e
            if not isinstance(donnees, dict):
                raise ErreurInstallation(f"{chemin} is not a JSON object: left untouched.")
            chemin.with_name(chemin.name + SUFFIXE_SAUVEGARDE).write_text(brut, encoding="utf-8")
    serveurs = donnees.get("mcpServers")
    if not isinstance(serveurs, dict):
        serveurs = donnees["mcpServers"] = {}
    serveurs[NOM_SERVEUR] = ({"type": "stdio", **bloc} if bloc_type else dict(bloc))
    chemin.parent.mkdir(parents=True, exist_ok=True)
    chemin.write_text(json.dumps(donnees, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def installer(liste: list[Cible], bloc: dict) -> list[Resultat]:
    """Écrit dans chaque cible ; l'échec de l'une n'empêche pas les autres."""
    rapport = []
    for c in liste:
        try:
            enregistrer(c.chemin, bloc, c.bloc_type)
            rapport.append(Resultat(c.nom, c.chemin, True))
        except (ErreurInstallation, OSError) as e:
            rapport.append(Resultat(c.nom, c.chemin, False, str(e)))
    return rapport


def verifier_python(version: tuple = tuple(sys.version_info[:3])) -> str | None:
    if tuple(version[:2]) < (3, 10):
        return (f"Python {'.'.join(map(str, version[:3]))} is too old: this project needs Python 3.10 or newer "
                "(python.org/downloads, tick \"Add python.exe to PATH\"), then delete the .venv-mcp folder and run the installer again.")
    return None


def dependances_manquantes(modules: tuple = MODULES) -> list[str]:
    return [m for m in modules if importlib.util.find_spec(m) is None]


async def _poignee_de_main(bloc: dict, errlog) -> int:
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client
    params = StdioServerParameters(command=bloc["command"], args=bloc.get("args", []), env=bloc.get("env"))
    async with stdio_client(params, errlog=errlog) as (lecture, ecriture):
        async with ClientSession(lecture, ecriture) as session:
            await session.initialize()
            return len((await session.list_tools()).tools)


def verifier(bloc: dict, delai_s: float = 120) -> int:
    """Démarre le serveur comme le fera Claude et renvoie le nombre d'outils ; sinon dit pourquoi, avec sa sortie d'erreur."""
    with tempfile.TemporaryFile("w+", encoding="utf-8", errors="replace") as errlog:
        try:
            return asyncio.run(asyncio.wait_for(_poignee_de_main(bloc, errlog), delai_s))
        except BaseException as e:                       # noqa: BLE001 — y compris les groupes d'erreurs d'anyio
            if isinstance(e, KeyboardInterrupt):
                raise
            errlog.flush(); errlog.seek(0)
            sortie = errlog.read().strip()[-1500:]
            cause = "timed out" if isinstance(e, asyncio.TimeoutError) else f"{type(e).__name__}: {e}"
            raise ErreurInstallation(f"The server did not start ({cause}).\n"
                                     + (f"Its error output:\n{sortie}" if sortie else "It printed nothing.")) from e


def avertissement_dossier(racine: Path, systeme: str | None = None, home: Path | None = None) -> str | None:
    """macOS interdit aux apps de lancer ce qui est dans Bureau, Documents ou Téléchargements, sauf autorisation explicite."""
    if (systeme or platform.system()) != "Darwin":
        return None
    home = Path(home) if home else Path.home()
    for nom in ("Desktop", "Documents", "Downloads"):
        if Path(racine).is_relative_to(home / nom):
            return (f"The project is in ~/{nom}, which macOS protects: the Claude app may fail to start the server there "
                    "(its log says \"Operation not permitted\"). Either move the project folder elsewhere (for example ~/Projects) "
                    f"and run this again, or allow Claude under System Settings > Privacy & Security > Files and Folders ({nom} Folder).")
    return None


def commande_autres_clients(bloc: dict) -> str:
    env = " ".join(f"{k}={v}" for k, v in bloc.get("env", {}).items())
    return (f"Any other MCP client (stdio): command \"{bloc['command']}\", arguments \"{' '.join(bloc.get('args', []))}\""
            + (f", environment variable {env}" if env else "") + ".")


def _racine() -> Path:
    return Path(__file__).resolve().parent.parent


def main(argv: list[str]) -> int:
    seulement_verifier = "--check" in argv
    racine = _racine()
    bloc = bloc_serveur(racine)
    echec = False

    def ligne(ok: bool, texte: str) -> None:
        print(("  [OK]  " if ok else "  [!!]  ") + texte)

    print(f"VFR Robot MCP server ({platform.system()}, Python {platform.python_version()})")
    probleme = verifier_python()
    ligne(probleme is None, f"Python {platform.python_version()}" if probleme is None else probleme)
    if probleme:
        return 1
    manquantes = dependances_manquantes()
    ligne(not manquantes, "Dependencies installed" if not manquantes else
          f"Missing: {', '.join(manquantes)}. Run: \"{sys.executable}\" -m pip install -r webapp/requirements-mcp.txt")
    if manquantes:
        return 1

    if not seulement_verifier:
        for r in installer(cibles(), bloc):
            ligne(r.ok, f"{r.nom}: registered in {r.chemin}" if r.ok else f"{r.nom}: {r.detail}")
            echec = echec or not r.ok

    try:
        n = verifier(bloc)
        ligne(True, f"The server starts and offers {n} tools")
    except ErreurInstallation as e:
        ligne(False, str(e))
        return 1
    if echec:
        print("\nSome Claude files could not be updated (see above).")
        return 1
    alerte = avertissement_dossier(racine)
    if alerte:
        ligne(False, alerte)
    print("\n" + commande_autres_clients(bloc))
    if not seulement_verifier:
        print("\nDone. Quit Claude completely (also from the system tray / menu bar), reopen it and start a new conversation.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
