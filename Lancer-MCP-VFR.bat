@echo off
rem VFR Robot "recipes" MCP server: one-time setup on Windows (see docs/14-serveur-mcp.md).
rem Double-click it. Claude can also run it with --install (same thing, without the final pause).
rem It does not stay open: Claude starts the server by itself whenever it needs it.
rem The server cannot run or drive the robot or the dispenser; everything stays on this PC.
rem The registration in Claude is done by webapp\installer_mcp.py (no PATH, no hand editing).
chcp 65001 >nul
title VFR Robot - Claude setup
cd /d "%~dp0"
set "ARG=%~1"
set "PY=%CD%\.venv-mcp\Scripts\python.exe"
set "BASEPY="

echo === VFR Robot MCP server: setup ===
if not exist "webapp\installer_mcp.py" goto :noproject

rem A separate environment, so that the application's own one is left untouched
if exist "%PY%" goto :deps
echo Creating the Python environment (.venv-mcp)...
rem "python" can be the Microsoft Store stub that opens the Store: check that it really runs, else try the "py" launcher
python -c "import sys" >nul 2>nul
if not errorlevel 1 set "BASEPY=python"
if not defined BASEPY (py -3 -c "import sys" >nul 2>nul && set "BASEPY=py -3")
if not defined BASEPY goto :nopython
%BASEPY% -m venv .venv-mcp
if errorlevel 1 goto :nopython

:deps
echo Installing dependencies (a few minutes the first time)...
"%PY%" -m pip install --disable-pip-version-check -r webapp\requirements-mcp.txt
if errorlevel 1 goto :fail

echo Checking the embedding model (about 220 MB, downloaded once)...
pushd webapp
"%PY%" -c "from serveur_mcp.index import embedder_fastembed; embedder_fastembed().embarquer(['test']); print('Embedding model ready.')"
set "RC=%errorlevel%"
popd
if not "%RC%"=="0" goto :nomodel

echo.
"%PY%" webapp\installer_mcp.py
if errorlevel 1 goto :error
set "CODE=0"
goto :end

:noproject
echo Project not found: keep this file at the root of the VFR Robot folder.
goto :error
:nopython
echo Python 3.10 or newer was not found. Install it from python.org/downloads, tick "Add python.exe to PATH",
echo then double-click this file again. If it keeps failing, delete the .venv-mcp folder first.
goto :error
:nomodel
echo Model download failed (internet is needed the first time). Check the connection and run this file again.
goto :error
:fail
echo Installation failed: read the message above. Often: no internet, or Python older than 3.10.
:error
set "CODE=1"

:end
echo.
if not "%ARG%"=="--install" pause
exit /b %CODE%
