#!/bin/bash
# 두 번 누르면 PICKUT(피컷)이 켜진다. 이 창을 닫으면 꺼진다.
cd "$(dirname "$0")" || exit 1
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
URL="http://127.0.0.1:4777"
if curl -s -m 2 "$URL" | grep -q "<title>PICKUT"; then open "$URL"; exit 0; fi
if ! command -v node >/dev/null; then echo "Node.js가 필요해요. https://nodejs.org 에서 설치한 뒤 다시 열어 주세요."; read -r; exit 1; fi
if [ ! -x analyzer/analyzer ] || [ analyzer/analyzer.m -nt analyzer/analyzer ]; then
  echo "영상 분석기를 준비하고 있어요…"
  ./analyzer/build.sh || { echo "분석기를 준비하지 못했어요. 검색과 링크 추가는 쓸 수 있어요."; }
fi
(for _ in 1 2 3 4 5 6 7 8 9 10; do sleep 0.5; curl -s -m 1 "$URL" >/dev/null && open "$URL" && break; done) &
node server.js || { echo "앱이 꺼졌어요. 위에 적힌 내용을 확인해 주세요."; read -r; }
