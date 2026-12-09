@echo off
rem VFR Robot "recipes" MCP server: one-time setup on Windows (see docs/14-serveur-mcp.md).
rem Double-click it, or let Claude run it with --install (same thing, without the final pause).
rem It does not stay open: Claude starts the server by itself whenever it needs it.
rem The server cannot run or drive the robot or the dispenser; everything stays on this PC.
chcp 65001 >nul
title VFR Robot - Claude setup
cd /d "%~dp0"
set "ARG=%~1"
set "ROOT=%CD%"
set "PY=%CD%\.venv-mcp\Scripts\python.exe"

echo === VFR Robot MCP server: setup ===
if not exist "webapp\serveur_mcp\__main__.py" goto :noproject

rem A separate environment, so that the application's own one is left untouched
if exist "%PY%" goto :deps
echo Creating the Python environment (.venv-mcp)...
python -m venv .venv-mcp
if errorlevel 1 goto :nopython

:deps
echo Installing dependencies...
"%PY%" -m pip install -q -r webapp\requirements-mcp.txt
if errorlevel 1 goto :fail

echo Checking the embedding model (about 220 MB, downloaded once)...
cd webapp
"%PY%" -c "from serveur_mcp.index import embedder_fastembed; embedder_fastembed().embarquer(['test']); print('Embedding model ready.')"
if errorlevel 1 goto :nomodel
cd ..

echo.
where claude >nul 2>nul
if errorlevel 1 goto :noclaude
call claude mcp remove vfr-recettes --scope user >nul 2>nul
call claude mcp add vfr-recettes --scope user -e "PYTHONPATH=%ROOT%\webapp" -- "%PY%" -m serveur_mcp >nul 2>nul
if errorlevel 1 goto :noregister
echo Claude Code: server 'vfr-recettes' registered (open a new Claude Code session to use it).
goto :desktop

:noregister
echo Claude Code: registration failed. Run by hand:
echo   claude mcp add vfr-recettes --scope user -e "PYTHONPATH=%ROOT%\webapp" -- "%PY%" -m serveur_mcp
goto :desktop

:noclaude
echo Claude Code not found in the PATH: registration skipped.

:desktop
echo.
echo Claude desktop app: add this to %%APPDATA%%\Claude\claude_desktop_config.json
echo (Claude menu ^> Settings ^> Developer ^> Edit Config), then quit and reopen Claude:
echo.
"%PY%" -c "import json,os; r=os.getcwd(); print(json.dumps({'mcpServers': {'vfr-recettes': {'command': os.path.join(r,'.venv-mcp','Scripts','python.exe'), 'args': ['-m','serveur_mcp'], 'env': {'PYTHONPATH': os.path.join(r,'webapp')}}}}, indent=2))"
set "CODE=0"
goto :end

:noproject
echo Project not found: keep this file at the root of the VFR Robot folder.
goto :error
:nopython
echo Python not found. Install Python 3.10 or newer from python.org, ticking "Add to PATH".
goto :error
:nomodel
cd ..
echo Model download failed (internet is needed the first time).
goto :error
:fail
echo Installation failed.
:error
set "CODE=1"

:end
echo.
if not "%ARG%"=="--install" pause
exit /b %CODE%
