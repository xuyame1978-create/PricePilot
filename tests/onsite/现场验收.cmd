@echo off
chcp 65001 >nul
setlocal
set "PP_NODE=%LOCALAPPDATA%\Programs\PricePilot-T032\runtime\node.exe"
if not exist "%PP_NODE%" (
  echo 请先安装 PricePilot Windows x64 版。
  pause
  exit /b 1
)
"%PP_NODE%" "%~dp0prepare.cjs"
if errorlevel 1 pause
