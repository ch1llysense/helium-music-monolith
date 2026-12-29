@echo off
setlocal
chcp 65001 >nul
title Helium Music Studio

cd /d "%~dp0"

if "%PORT%"=="" set "PORT=4321"

rem Opcjonalnie odkomentuj ponizsze linie, aby uzyc zywego Gemini API:
rem set "GEMINI_API_KEY=twoj-klucz"
rem set "GEMINI_MODEL=gemini-2.5-flash"

where node >nul 2>nul
if errorlevel 1 (
    echo [BLAD] Nie znaleziono Node.js w systemie.
    echo Zainstaluj Node.js 20+ ze strony: https://nodejs.org/
    echo.
    pause
    exit /b 1
)

for /f "delims=v." %%v in ('node -v') do set "NODE_MAJOR=%%v"
if %NODE_MAJOR% LSS 20 (
    echo [UWAGA] Wykryto Node.js v%NODE_MAJOR%. Zalecana wersja to Node.js 20 lub nowsza.
    echo.
)

if not exist "src\main.mjs" (
    echo [BLAD] Nie znaleziono pliku src\main.mjs w katalogu projektu.
    echo Upewnij sie, ze plik .bat znajduje sie w glownym folderze helium-music-monolith.
    echo.
    pause
    exit /b 1
)

echo Uruchamiam Helium Music Studio na http://localhost:%PORT% ...
echo Aby zatrzymac serwer, nacisnij Ctrl+C lub zamknij to okno.
echo.

start "" /b cmd /c "ping -n 3 127.0.0.1 >nul && start http://localhost:%PORT%"
node src\main.mjs

echo.
echo Serwer zostal zatrzymany.
pause
