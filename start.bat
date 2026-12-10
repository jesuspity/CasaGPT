@echo off
cd /d "%~dp0"
if "%PORT%"=="" set PORT=3210
if not exist node_modules (
  echo Instalando dependencias ^(primeira execucao^)...
  call npm install || exit /b 1
)
echo Compilando a interface...
call npm run build >nul || exit /b 1
echo Abrindo Casa GPT em http://127.0.0.1:%PORT%
start "" cmd /c "timeout /t 2 >nul & start http://127.0.0.1:%PORT%"
call npm start
pause
