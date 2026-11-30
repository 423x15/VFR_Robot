@echo off
chcp 65001 >nul
title VFR Robot - server
cd /d "%~dp0"

echo === Updating the code (git pull) ===
git pull
echo.

rem Project Python (.venv) if it exists, otherwise system Python
set "PY=python"
if exist ".venv\Scripts\python.exe" set "PY=.venv\Scripts\python.exe"

rem PIN code: by default a random code is shown below at every start.
rem For a fixed code, remove "rem" before the next line and choose 4 to 12 digits:
rem set VFR_PIN=123456

rem PC address on the Wi-Fi (for the iPad). Empty if not found.
set "IPLAN="
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias 'Wi-Fi' -ErrorAction SilentlyContinue).IPAddress"`) do set "IPLAN=%%i"

echo === Starting the server: look for the "Webapp access PIN code" line below ===
echo === (closing this window stops the server) ===
echo.
echo On this PC: http://localhost:8000
if defined IPLAN (echo On the iPad ^(same Wi-Fi^): http://%IPLAN%:8000) else (echo iPad: PC address not found, see ipconfig ^(port 8000^))
echo If the iPad cannot connect: allow port 8000 in the Windows firewall.
echo.

rem Open the browser after 4 seconds
start "" /min cmd /c "timeout /t 4 /nobreak >nul & start "" http://localhost:8000"

rem --host 0.0.0.0: the server is reachable from the network (iPad). The PIN code protects access.
"%PY%" -m uvicorn main:app --app-dir webapp --host 0.0.0.0 --port 8000

echo.
echo The server has stopped.
pause
