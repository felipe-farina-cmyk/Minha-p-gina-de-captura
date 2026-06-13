#!/bin/bash
# Abre o clone do advleads.com.br num servidor local (necessário pros vídeos de depoimento tocarem).
cd "$(dirname "$0")"
PORT=8731
# se a porta estiver ocupada, tenta a próxima livre
while lsof -i :$PORT >/dev/null 2>&1; do PORT=$((PORT+1)); done
echo "Servindo clone em http://localhost:$PORT ..."
python3 -m http.server $PORT >/dev/null 2>&1 &
SRV=$!
sleep 1
open "http://localhost:$PORT/index.html"
echo ""
echo "Clone aberto no navegador. Feche esta janela do Terminal para parar o servidor."
trap "kill $SRV 2>/dev/null" EXIT
wait $SRV
