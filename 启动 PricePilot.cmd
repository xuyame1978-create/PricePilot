@echo off
setlocal
set "installed=%LOCALAPPDATA%\Programs\PricePilot-T032\build\desktop\PricePilot.exe"
if not exist "%installed%" set "installed=%LOCALAPPDATA%\Programs\PricePilot\build\desktop\PricePilot.exe"
if exist "%installed%" (
  start "" "%installed%"
  exit /b
)
pushd "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\desktop\install.ps1" -BuildOnly
if errorlevel 1 (
  pause
  popd
  exit /b 1
)
start "" ".\build\desktop\PricePilot.exe"
popd
