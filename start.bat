@echo off
chcp 65001 >nul
title TikLive Pulse - TikTok LIVE Interactive Studio
echo ========================================================
echo   TikLive Pulse - TikTok LIVE Interactive Web App
echo   Dashboard: http://localhost:3000
echo   Overlay:   http://localhost:3000/overlay
echo ========================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERREUR / خطأ] Node.js n'est pas installe ou introuvable dans PATH.
    echo Installez Node.js LTS depuis: https://nodejs.org/
    echo Ou lancez dans PowerShell: winget install OpenJS.NodeJS.LTS
    echo.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [INFO] Installation des dependances npm...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERREUR] Echec de npm install.
        pause
        exit /b 1
    )
)

echo [INFO] Demarrage du serveur sur http://localhost:3000 ...
start "" "http://localhost:3000"
node server/index.js
pause
