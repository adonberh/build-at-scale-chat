#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

team="${1:-}"
scenario="${2:-}"
if [ -z "$team" ] || [ -z "$scenario" ]; then
  echo "Usage: ./scripts/load-test.sh TEAM SCENARIO"
  echo "Scenarios: smoke baseline 10x 100x spike websocket"
  exit 1
fi

if [ -z "${WORKSHOP_PASSWORD:-}" ]; then
  echo "ERROR: export WORKSHOP_PASSWORD before running an authenticated load test."
  exit 1
fi

case "$scenario" in
  smoke|baseline|10x|100x|spike|websocket) ;;
  *) echo "ERROR: unknown scenario '$scenario'. Use smoke, baseline, 10x, 100x, spike, or websocket."; exit 1 ;;
esac

if ! printf '%s' "$team" | grep -Eq '^[A-Za-z0-9_-]+$'; then
  echo "ERROR: TEAM may contain only letters, numbers, underscores, and hyphens."
  exit 1
fi

mkdir -p load-tests/results
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
output_file="${team}-${scenario}-${timestamp}.json"
target="${BASE_URL:-http://frontend}"

echo "Team: $team"
echo "Scenario: $scenario"
echo "Target: ${BASE_URL:-http://localhost:3000}"
echo "Result: load-tests/results/$output_file"

if command -v k6 >/dev/null 2>&1; then
  target="${BASE_URL:-http://localhost:3000}"
  k6 run \
    -e TEAM="$team" -e SCENARIO="$scenario" -e BASE_URL="$target" -e WORKSHOP_PASSWORD="$WORKSHOP_PASSWORD" \
    -e OUTPUT_PATH="load-tests/results/$output_file" \
    "load-tests/$scenario.js"
else
  if ! docker info >/dev/null 2>&1; then
    echo "ERROR: k6 is not installed and Docker is not running."
    exit 1
  fi
  network_args=()
  if docker network inspect build-at-scale-chat_default >/dev/null 2>&1; then
    network_args=(--network build-at-scale-chat_default)
  elif [ -z "${BASE_URL:-}" ]; then
    echo "ERROR: local workshop network is not running. Start it with ./scripts/local-up.sh."
    exit 1
  fi
  docker run --rm \
    -e WORKSHOP_PASSWORD \
    "${network_args[@]}" \
    -v "$PWD/load-tests:/tests:ro" \
    -v "$PWD/load-tests/results:/results" \
    grafana/k6:0.54.0 run \
    -e TEAM="$team" -e SCENARIO="$scenario" -e BASE_URL="$target" \
    -e OUTPUT_PATH="/results/$output_file" \
    "/tests/$scenario.js"
fi
