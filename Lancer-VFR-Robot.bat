@echo off
chcp 65001 >nul
title VFR Robot - serveur
cd /d "%~dp0"

echo === Mise a jour du code (git pull) ===
git pull
echo.

rem Python du projet (.venv) s'il existe, sinon python du systeme
set "PY=python"
if exist ".venv\Scripts\python.exe" set "PY=.venv\Scripts\python.exe"

rem Code PIN : par defaut un code aleatoire est affiche ci-dessous a chaque demarrage.
rem Pour un code fixe, enlever "rem" devant la ligne suivante et choisir 4 a 12 chiffres :
rem set VFR_PIN=123456

echo === Demarrage du serveur : cherche la ligne "Code PIN d'acces" ci-dessous ===
echo === (fermer cette fenetre = arreter le serveur) ===
echo.

rem Ouvre le navigateur apres 4 secondes
start "" /min cmd /c "timeout /t 4 /nobreak >nul & start "" http://localhost:8000"

"%PY%" -m uvicorn main:app --app-dir webapp --port 8000

echo.
echo Le serveur s'est arrete.
pause
