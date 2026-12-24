#!/usr/bin/env bash
# Runs the browser tests (the dashboard's smoke.ts and twofactor.ts, the operator console's smoke.ts) against a stack of
# its own, then takes that stack down again.
#
#   ./e2e-ci.sh                                   # mongod on localhost:27017
#   ENVFRONT_MONGO_URI=mongodb://... ./e2e-ci.sh  # another MongoDB (ENVFRONT_TEST_MONGO_URI is used when set)
#
# The stack is ../../dev.sh's (api, delivery, worker, dashboard; Valkey in Docker), on a database of its own,
# envfront_e2e_<time>_<pid>, which is dropped at the end whatever the result. Mail goes to the api log, so the
# steps that wait for a mail run too. Needs what dev.sh needs (go, bun, python3, mongosh, Docker or a Valkey).
#
# It refuses to start where a dev stack of this checkout is already up: dev.sh keeps one stack per checkout
# (../../.dev), and this script would take yours down. Use another checkout or a test machine.
#
# Exit code: 0 when all three pass. Screenshots: $SHOT_DIR/pw and pw-admin (default: a new temp dir, printed at the end).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLATFORM="$(cd "$HERE/../.." && pwd)"
DEV="$PLATFORM/.dev"

if [ -f "$DEV/pids/api.pid" ] && kill -0 "$(cat "$DEV/pids/api.pid")" 2>/dev/null; then
  echo "e2e-ci: a dev stack of this checkout is running; stop it first (./dev.sh down) or run this elsewhere" >&2
  exit 2
fi

export ENVFRONT_MONGO_URI="${ENVFRONT_MONGO_URI:-${ENVFRONT_TEST_MONGO_URI:-mongodb://localhost:27017}}"
export ENVFRONT_MONGO_DB="envfront_e2e_$(date +%s)_$$"
SHOT_DIR="${SHOT_DIR:-$(mktemp -d)}"
mkdir -p "$SHOT_DIR/pw" "$SHOT_DIR/pw-admin"

# dev.sh remembers its ports, and with them the database name, in .dev/ports.env: put back what was there, so the
# next ./dev.sh up of this checkout does not inherit this run's database.
KEPT=""
if [ -f "$DEV/ports.env" ]; then KEPT="$(mktemp)"; cp "$DEV/ports.env" "$KEPT"; fi

cleanup() {
  code=$?
  (cd "$PLATFORM" && ./dev.sh down >/dev/null 2>&1) || true
  if [ -n "$KEPT" ]; then mv "$KEPT" "$DEV/ports.env"; else rm -f "$DEV/ports.env"; fi
  mongosh --quiet "$ENVFRONT_MONGO_URI" --eval "db.getSiblingDB('$ENVFRONT_MONGO_DB').dropDatabase()" >/dev/null 2>&1 \
    || echo "e2e-ci: could not drop the database $ENVFRONT_MONGO_DB" >&2
  exit "$code"
}
trap cleanup EXIT

(cd "$PLATFORM" && ./dev.sh up --no-site --no-cli)
# shellcheck disable=SC1091
. "$DEV/ports.env"

cd "$HERE/.."
bunx playwright install chromium >/dev/null   # nothing to do when the browser is already there
DASH_URL="http://localhost:$ENVFRONT_DASHBOARD_PORT" CDN_URL="http://localhost:$ENVFRONT_DELIVERY_PORT" \
  E2E_API_LOG="$DEV/logs/api.log" SHOT_DIR="$SHOT_DIR" bun e2e/smoke.ts
echo "e2e-ci: two-factor"
DASH_URL="http://localhost:$ENVFRONT_DASHBOARD_PORT" E2E_API_LOG="$DEV/logs/api.log" SHOT_DIR="$SHOT_DIR" bun e2e/twofactor.ts
echo "e2e-ci: operator console"
(cd "$PLATFORM" && ./dev.sh operator >/dev/null)
# shellcheck disable=SC1091
. "$DEV/operator.env"
(cd "$PLATFORM/admin" && ADMIN_URL="http://localhost:$ENVFRONT_ADMIN_PORT" API_URL="http://localhost:$ENVFRONT_API_PORT" OPERATOR_EMAIL="${ENVFRONT_PLATFORM_ADMINS%%,*}" \
  OPERATOR_PASSWORD="$ENVFRONT_OPERATOR_PASSWORD" OPERATOR_TOTP="$ENVFRONT_OPERATOR_TOTP" E2E_API_LOG="$DEV/logs/api.log" SHOT_DIR="$SHOT_DIR" bun e2e/smoke.ts)
echo "e2e-ci: screenshots in $SHOT_DIR"
