@echo off
setlocal
cd /d "%~dp0"
echo ==========================================
echo  Casa GPT - instalacao das dependencias
echo ==========================================
node --version >nul 2>&1
if errorlevel 1 (
  echo ERRO: Node.js nao encontrado. Instale Node.js 22.13 ou superior (recomendado 24 LTS).
  pause
  exit /b 1
)
npm install && npm run build
if errorlevel 1 (
  echo ERRO: nao foi possivel instalar as dependencias.
  pause
  exit /b 1
)
echo Instalacao concluida.
pause
