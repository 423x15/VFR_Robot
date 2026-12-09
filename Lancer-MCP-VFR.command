#!/bin/bash
# Serveur MCP « recettes » de VFR Robot (voir docs/14-serveur-mcp.md).
#
# Deux usages, détectés automatiquement :
#  - double-clic dans le Finder (terminal interactif) : installe / met à jour les dépendances,
#    télécharge le modèle d'embedding, branche le serveur sur Claude Code et affiche la
#    configuration pour Claude Desktop ;
#  - avec --install : la même installation, sans terminal (c'est Claude qui l'exécute, voir
#    le texte à copier de la page « Live with Claude » de l'application) ;
#  - lancé par Claude (pas de terminal) : démarre le serveur MCP sur stdio, sans rien afficher
#    sur la sortie standard (elle est réservée au protocole).
# Le serveur ne peut ni lancer ni piloter le robot ou le doseur ; tout reste sur ce Mac.

# Dossier du script (en suivant un éventuel lien symbolique)
SRC="${BASH_SOURCE[0]}"
while [ -L "$SRC" ]; do
    D="$(cd "$(dirname "$SRC")" && pwd)"
    SRC="$(readlink "$SRC")"
    [[ "$SRC" != /* ]] && SRC="$D/$SRC"
done
DIR="$(cd "$(dirname "$SRC")" && pwd)"
[ -f "$DIR/webapp/serveur_mcp/__main__.py" ] || DIR="$HOME/Desktop/VFR_Robot"
PY="$DIR/.venv/bin/python"

# ---------- Mode serveur : lancé par Claude, aucun terminal ----------
if [ "$1" != "--install" ] && [ ! -t 0 ]; then
    [ -x "$PY" ] || { echo "VFR MCP: environment missing, double-click Lancer-MCP-VFR.command once." >&2; exit 1; }
    cd "$DIR/webapp" || exit 1
    exec "$PY" -m serveur_mcp
fi

# ---------- Mode installation : double-clic ou --install ----------
pause() { [ -t 0 ] || return 0; echo; read -n 1 -s -r -p "Press any key to close..."; }
cd "$DIR" 2>/dev/null && [ -f webapp/serveur_mcp/__main__.py ] || {
    echo "Project not found (looked in $DIR)."; pause; exit 1
}

echo "=== VFR Robot MCP server: setup ==="
if [ ! -x "$PY" ]; then
    echo "Creating the Python environment (.venv)..."
    python3 -m venv .venv || { echo "python3 not found."; pause; exit 1; }
fi
if ! cmp -s webapp/requirements-mcp.txt .venv/.requirements-mcp.installed; then
    echo "Installing dependencies (mcp + fastembed)..."
    "$PY" -m pip install -q -r webapp/requirements-mcp.txt \
        && cp webapp/requirements-mcp.txt .venv/.requirements-mcp.installed \
        || { echo "Installation failed."; pause; exit 1; }
fi

echo "Checking the embedding model (about 220 MB, downloaded once)..."
(cd webapp && "$PY" -c "
from serveur_mcp.index import embedder_fastembed
embedder_fastembed().embarquer(['test'])
print('Embedding model ready.')
") || { echo "Model download failed (internet needed the first time)."; pause; exit 1; }

echo
if command -v claude >/dev/null 2>&1; then
    claude mcp remove vfr-recettes --scope user >/dev/null 2>&1
    if claude mcp add vfr-recettes --scope user -- "$DIR/Lancer-MCP-VFR.command" >/dev/null 2>&1; then
        echo "Claude Code: server 'vfr-recettes' registered (open a new Claude Code session to use it)."
    else
        echo "Claude Code: registration failed. Run by hand:"
        echo "  claude mcp add vfr-recettes --scope user -- \"$DIR/Lancer-MCP-VFR.command\""
    fi
else
    echo "Claude Code not found in the PATH: registration skipped."
fi

echo
echo "Claude Desktop: add this block to claude_desktop_config.json"
echo "(Claude menu > Settings > Developer > Edit Config), then restart Claude Desktop:"
echo
echo "  \"mcpServers\": { \"vfr-recettes\": { \"command\": \"$DIR/Lancer-MCP-VFR.command\" } }"
pause
