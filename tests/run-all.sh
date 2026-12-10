#!/usr/bin/env bash
# Runs every test suite. Starts a static server on :8766 if one isn't running.
set -u
cd "$(dirname "$0")/.."
curl -s -o /dev/null localhost:8766/ || { python3 -m http.server 8766 >/dev/null 2>&1 & SRV=$!; sleep 1; }
status=0
node --test tests/encounters.test.js tests/flags-api.test.js || status=1
for f in game.e2e e2e intro.e2e music.e2e riffle.e2e layout.e2e; do echo "== $f"; node tests/$f.js || status=1; done
[ -n "${SRV:-}" ] && kill $SRV
exit $status
