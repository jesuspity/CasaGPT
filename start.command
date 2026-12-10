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
# caffeinate evita que o Mac durma enquanto o programa está aberto (importante para o acesso remoto)
PORT=$PORT caffeinate -i npm start
