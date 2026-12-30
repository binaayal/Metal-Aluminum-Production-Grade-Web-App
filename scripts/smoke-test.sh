#!/usr/bin/env bash
# Production smoke test: start the built server the way Render runs it and check the
# critical paths end to end. Expects both apps built (npm run build, backend npm run
# build), migrations applied, and the first owner seeded with SMOKE_EMAIL/SMOKE_PASSWORD.
#
#   DATABASE_URL=... SESSION_SECRET=... SMOKE_EMAIL=... SMOKE_PASSWORD=... scripts/smoke-test.sh
set -euo pipefail

PORT="${PORT:-4100}"
BASE="http://127.0.0.1:${PORT}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
JAR="$(mktemp)"
LOG="$(mktemp)"

cd "$ROOT/backend"
NODE_ENV=production TRUST_PROXY=true PORT="$PORT" node dist/server.js >"$LOG" 2>&1 &
SERVER_PID=$!
trap 'kill "$SERVER_PID" 2>/dev/null || true; rm -f "$JAR"' EXIT

for _ in $(seq 1 30); do curl -sf "$BASE/health" >/dev/null && break; sleep 1; done

fail() { echo "FAIL: $*"; echo "--- server log ---"; tail -40 "$LOG"; exit 1; }
pass() { echo "ok   $*"; }

# As seen through Render's TLS-terminating proxy
PROXY=(-H 'X-Forwarded-Proto: https' -H 'X-Forwarded-For: 203.0.113.10')

curl -sf "$BASE/health" | grep -q '"database":"ok"' || fail "/health reports the database"; pass "/health: database ok"

INDEX="$(curl -sf "$BASE/")" || fail "GET / serves the UI"
echo "$INDEX" | grep -q 'id="root"' || fail "index.html has the app root"; pass "GET / serves index.html"
ASSET="$(echo "$INDEX" | grep -o '/assets/[^"]*\.js' | head -1)"
[ -n "$ASSET" ] || fail "index.html references a JS bundle"
curl -sfI "$BASE$ASSET" | grep -qi 'cache-control: .*immutable' || fail "assets are served with an immutable cache"; pass "GET $ASSET (immutable cache)"
curl -sf "$BASE/production/deep-link" | grep -q 'id="root"' || fail "client routes fall back to index.html"; pass "SPA deep link falls back to index.html"
curl -sfI "$BASE/" | grep -qi 'content-security-policy' || fail "security headers present"; pass "security headers present"

[ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/inventory/items")" = 401 ] || fail "API requires a session"; pass "API rejects anonymous requests"

HEADERS="$(curl -s -D - -o /dev/null -c "$JAR" "${PROXY[@]}" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$SMOKE_EMAIL\",\"password\":\"$SMOKE_PASSWORD\"}" "$BASE/api/auth/login")"
echo "$HEADERS" | head -1 | grep -q ' 200' || fail "owner can log in"
echo "$HEADERS" | grep -i '^set-cookie: sessionId=' | grep -qi 'secure' || fail "session cookie is Secure"; pass "owner login over proxied HTTPS sets a Secure cookie"
# curl won't send a Secure cookie over http, so pass it explicitly
COOKIE="$(awk '$6 == "sessionId" { print "sessionId=" $7 }' "$JAR")"
curl -sf "${PROXY[@]}" -H "Cookie: $COOKIE" "$BASE/api/reports/summary" | grep -q '"lowStockCount"' || fail "authenticated API call"; pass "authenticated API call"

echo "SMOKE TEST PASSED"
