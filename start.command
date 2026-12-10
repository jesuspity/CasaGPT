#!/bin/zsh
cd "$(dirname "$0")"
PORT=${PORT:-3210}
if [ ! -d node_modules ]; then
  echo "Instalando dependências (primeira execução)..."
  npm install || exit 1
fi
echo "Compilando a interface..."
npm run build >/dev/null || exit 1
echo "Abrindo Casa GPT em http://127.0.0.1:$PORT"
( sleep 2; open "http://127.0.0.1:$PORT" ) &
PORT=$PORT npm start
