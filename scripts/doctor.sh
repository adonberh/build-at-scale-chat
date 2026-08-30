#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

for command in docker curl; do
  if ! command -v "$command" >/dev/null; then
    echo "ERROR: '$command' is not installed or is not on PATH."
    exit 1
  fi
done

if ! docker compose version >/dev/null 2>&1; then
  echo "ERROR: Docker Compose is unavailable. Install or update Docker Desktop."
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "ERROR: Docker is installed but its daemon is not running. Start Docker Desktop and retry."
  exit 1
fi

if [ -z "${WORKSHOP_PASSWORD:-}" ] && { [ ! -f .env ] || ! grep -Eq '^WORKSHOP_PASSWORD=.+$' .env; }; then
  echo "ERROR: WORKSHOP_PASSWORD is not configured."
  echo "Copy .env.example to .env, then replace the example workshop password."
  exit 1
fi

port_owner="$(docker ps --filter publish=3000 --format '{{.Names}}' | head -n 1)"
if [ -n "$port_owner" ] && [ "$port_owner" != "build-at-scale-chat-frontend-1" ]; then
  echo "ERROR: port 3000 is already used by Docker container '$port_owner'."
  echo "Stop that container before starting this workshop environment."
  exit 1
fi

kafka_ui_port="${KAFKA_UI_PORT:-8080}"
kafka_ui_owner="$(docker ps --filter "publish=${kafka_ui_port}" --format '{{.Names}}' | head -n 1)"
if [ -n "$kafka_ui_owner" ] && [ "$kafka_ui_owner" != "build-at-scale-chat-kafka-ui-1" ]; then
  echo "ERROR: port ${kafka_ui_port} is already used by Docker container '$kafka_ui_owner'."
  echo "Stop that container or set KAFKA_UI_PORT before starting this workshop environment."
  exit 1
fi

echo "OK: Docker daemon is running."
echo "OK: Docker Compose is available."
echo "OK: port 3000 is the workshop frontend URL."
echo "OK: port ${kafka_ui_port} is the Kafka UI URL."
echo "OK: workshop access password is configured (value not displayed)."
echo "Preflight passed."
