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

rem Adresse du PC sur le Wi-Fi (pour l'iPad). Vide si introuvable.
set "IPLAN="
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias 'Wi-Fi' -ErrorAction SilentlyContinue).IPAddress"`) do set "IPLAN=%%i"

echo === Demarrage du serveur : cherche la ligne "Code PIN d'acces" ci-dessous ===
echo === (fermer cette fenetre = arreter le serveur) ===
echo.
echo Sur ce PC : http://localhost:8000
if defined IPLAN (echo Sur l'iPad ^(meme Wi-Fi^) : http://%IPLAN%:8000) else (echo iPad : adresse du PC introuvable, voir ipconfig ^(port 8000^))
echo Si l'iPad n'y arrive pas : autoriser le port 8000 dans le pare-feu Windows.
echo.

rem Ouvre le navigateur apres 4 secondes
start "" /min cmd /c "timeout /t 4 /nobreak >nul & start "" http://localhost:8000"

rem --host 0.0.0.0 : le serveur est joignable depuis le reseau (iPad). Le code PIN protege l'acces.
"%PY%" -m uvicorn main:app --app-dir webapp --host 0.0.0.0 --port 8000

echo.
echo Le serveur s'est arrete.
pause
