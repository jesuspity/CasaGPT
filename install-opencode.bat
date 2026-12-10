@echo off
npm install -g @opencode/cli
if errorlevel 1 (
  echo Nao foi possivel instalar a CLI. Consulte https://opencode.ai/docs/ para obter o binario correspondente ao seu sistema.
  pause
  exit /b 1
)
opencode --version
pause
