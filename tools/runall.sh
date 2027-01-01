#!/bin/bash
# 平行跑全部既有測試（最多 3 個）。用法：tools/runall.sh [目錄，預設是 repo]
cd "${1:-$(dirname "$0")/..}"; mkdir -p out; export NODE_PATH=${NODE_PATH:-$(npm root -g)}
printf '%s\n' "test.js" "touch.test.js" "smooth.test.js" "moves.test.js" "recognise.test.js" "events.test.js closeout" "events.test.js pitch" "events.test.js fat" "player.test.js rides1" "player.test.js rides2" "player.test.js long" "player.test.js mid" "player.test.js short" "player.test.js fish" "e2e.test.js" | xargs -P 3 -I{} sh -c 'n=$(echo "{}" | tr " " _); node {} > out/$n.txt 2>&1; echo "$? {}"'
