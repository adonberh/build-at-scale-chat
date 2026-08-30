#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -z "${WORKSHOP_PASSWORD:-}" ] && { [ ! -f .env ] || ! grep -Eq '^WORKSHOP_PASSWORD=.+$' .env; }; then
  echo "ERROR: WORKSHOP_PASSWORD is not configured."
  echo "Run: cp .env.example .env"
  echo "Then edit WORKSHOP_PASSWORD in .env and retry."
  exit 1
fi

echo "Starting PostgreSQL, Kafka, Kafka UI, chat-service, and frontend..."
chat_replicas="${CHAT_REPLICAS:-2}"
docker compose up --build --force-recreate --scale "chat-service=${chat_replicas}" -d

echo "Waiting for the complete application to become healthy..."
frontend_port="${FRONTEND_PORT:-3000}"
kafka_ui_port="${KAFKA_UI_PORT:-8080}"
for attempt in $(seq 1 60); do
  if curl --fail --silent "http://localhost:${frontend_port}/health" >/dev/null 2>&1; then
    echo "Ready: http://localhost:${frontend_port}"
    echo "Health: http://localhost:${frontend_port}/health"
    echo "Kafka UI: http://localhost:${kafka_ui_port}"
    exit 0
  fi
  sleep 2
done

echo "ERROR: the application did not become healthy within 120 seconds."
echo "Recent container logs:"
docker compose logs --tail=80
exit 1
