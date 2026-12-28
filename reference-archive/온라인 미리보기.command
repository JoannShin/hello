#!/bin/bash
# 온라인 서비스를 이 Mac에서만 켜 본다. 이 창을 닫으면 꺼진다. 다른 사람은 들어올 수 없다.
cd "$(dirname "$0")" || exit 1
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH" NODE_NO_WARNINGS=1
unset NODE_ENV
URL="http://127.0.0.1:4888"
if curl -s -m 2 "$URL/health" | grep -q '"ok"'; then open "$URL"; exit 0; fi
if ! command -v node >/dev/null; then echo "Node.js가 필요해요. https://nodejs.org 에서 설치한 뒤 다시 열어 주세요."; read -r; exit 1; fi
FIRST="$URL"
if node cloud/node.js empty; then
  read -r -p "운영자로 쓸 이메일을 적고 엔터를 누르세요: " EMAIL
  FIRST=$(node cloud/node.js invite "$EMAIL") || { read -r; exit 1; }
fi
(for _ in 1 2 3 4 5 6 7 8 9 10; do sleep 0.5; curl -s -m 1 "$URL/health" >/dev/null && open "$FIRST" && break; done) &
node cloud/node.js || { echo "서비스가 꺼졌어요. 위에 적힌 내용을 확인해 주세요."; read -r; }
