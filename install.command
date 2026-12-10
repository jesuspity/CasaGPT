#!/bin/zsh
cd "$(dirname "$0")"
echo "Instalando dependências do Casa GPT v2..."
npm install && npm run build && echo "Pronto. Use start.command para iniciar."
