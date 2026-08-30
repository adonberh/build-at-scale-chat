#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if ! command -v jq >/dev/null 2>&1; then
  echo "ERROR: jq is required to format Kafka debug output."
  exit 1
fi

samples="${1:-6}"
echo "Sampling Kafka state from chat-service instances..."
for sample in $(seq 1 "$samples"); do
  curl --fail --silent --header 'Connection: close' http://localhost:3000/api/kafka | jq '{
    topic,
    clientId,
    consumerId,
    groupId,
    lag,
    latestDelivery: .recentDeliveries[0]
  }'
  sleep 1
done

echo "Kafka broker container:"
docker compose ps kafka
