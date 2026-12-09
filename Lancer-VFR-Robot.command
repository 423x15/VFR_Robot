#!/bin/bash
# Lanceur macOS (équivalent de Lancer-VFR-Robot.bat) : double-clic dans le Finder.
# Fait un git pull, prépare l'environnement Python au premier lancement,
# démarre le serveur et ouvre le navigateur. Fermer la fenêtre Terminal arrête le serveur.
# Peut être copié sur le Bureau : à défaut, le projet est cherché dans ~/Desktop/VFR_Robot.

# Dossier du script (en suivant un éventuel lien symbolique)
SRC="${BASH_SOURCE[0]}"
while [ -L "$SRC" ]; do
    D="$(cd "$(dirname "$SRC")" && pwd)"
    SRC="$(readlink "$SRC")"
    [[ "$SRC" != /* ]] && SRC="$D/$SRC"
done
DIR="$(cd "$(dirname "$SRC")" && pwd)"
[ -f "$DIR/webapp/main.py" ] || DIR="$HOME/Desktop/VFR_Robot"

cd "$DIR" 2>/dev/null && [ -f webapp/main.py ] || {
    echo "Project not found (looked in $DIR)."; read -n 1 -s -r -p "Press any key to close..."; exit 1
}

echo "=== Updating the code (git pull) ==="
git pull
echo

# Environnement Python du projet (créé au premier lancement)
if [ ! -x .venv/bin/python ]; then
    echo "=== First launch: creating the Python environment (.venv) ==="
    python3 -m venv .venv || { echo "python3 not found."; read -n 1 -s -r -p "Press any key to close..."; exit 1; }
fi
PY=".venv/bin/python"
# Installe les dépendances seulement si le fichier a changé depuis la dernière fois
if ! cmp -s webapp/requirements.txt .venv/.requirements.installed; then
    echo "=== Installing dependencies ==="
    "$PY" -m pip install -q -r webapp/requirements.txt \
        && cp webapp/requirements.txt .venv/.requirements.installed
    echo
fi

# Code PIN : par défaut un code aléatoire est affiché à chaque démarrage.
# Pour un code fixe, décommenter la ligne suivante (4 à 12 chiffres) :
# export VFR_PIN=123456

# Adresse du Mac sur le Wi-Fi (pour l'iPad)
IPLAN="$(ipconfig getifaddr en0 2>/dev/null)"

echo "=== Starting the server: look for the \"Webapp access PIN code\" line below ==="
echo "=== (closing this window stops the server) ==="
echo
echo "On this Mac: http://localhost:8000"
if [ -n "$IPLAN" ]; then
    echo "On the iPad (same Wi-Fi): http://$IPLAN:8000"
else
    echo "iPad: Mac address not found (port 8000)"
fi
echo

# Une ancienne fenêtre encore ouverte garderait le port : le navigateur montrerait l'ancien serveur, sans les nouveautés.
if lsof -nP -iTCP:8000 -sTCP:LISTEN >/dev/null 2>&1; then
    echo "A VFR Robot server is already running (port 8000)."
    echo "Close its Terminal window first, then launch again: otherwise you keep the old version."
    read -n 1 -s -r -p "Press any key to close..."; exit 1
fi

# Ouvre le navigateur après 4 secondes
( sleep 4; open "http://localhost:8000" ) &

# --host 0.0.0.0 : accessible depuis le réseau (iPad). Le code PIN protège l'accès.
"$PY" -m uvicorn main:app --app-dir webapp --host 0.0.0.0 --port 8000

echo
echo "The server has stopped."
read -n 1 -s -r -p "Press any key to close..."
