#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
public_url="${1:-http://localhost}"
public_url="${public_url%/}"
for command in docker curl mktemp awk grep; do
  command -v "$command" >/dev/null || { echo "ERROR: '$command' is required."; exit 1; }
done

echo "== Compose state =="
docker compose ps

healthy_container() {
  local service="$1"
  local container_id
  container_id="$(docker compose ps -q "$service")"
  [ -n "$container_id" ] || { echo "ERROR: $service has no running container."; exit 1; }
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$container_id")" = "healthy" ] ||
    { echo "ERROR: $service is not healthy."; exit 1; }
}

healthy_container frontend
healthy_container postgres
healthy_container kafka

chat_containers="$(docker compose ps -q chat-service)"
chat_count="$(printf '%s\n' "$chat_containers" | awk 'NF { count++ } END { print count+0 }')"
if [ "$chat_count" -ne 2 ]; then
  echo "ERROR: expected 2 chat-service containers, found $chat_count."
  exit 1
fi
for container_id in $chat_containers; do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$container_id")" = "healthy" ] ||
    { echo "ERROR: chat-service container $container_id is not healthy."; exit 1; }
done
chat_tools_container="${chat_containers%%$'\n'*}"
echo "PASS: frontend, PostgreSQL, Kafka, and 2 chat replicas are healthy."

setup_id="$(docker compose ps -a -q kafka-setup)"
[ -n "$setup_id" ] || { echo "ERROR: kafka-setup container is missing."; exit 1; }
[ "$(docker inspect -f '{{.State.ExitCode}}' "$setup_id")" = "0" ] ||
  { echo "ERROR: kafka-setup did not exit successfully."; exit 1; }
echo "PASS: Kafka topic setup completed successfully."

curl --fail --silent --show-error "$public_url/" >/dev/null
health="$(curl --fail --silent --show-error "$public_url/health")"
printf '%s' "$health" | grep -q '"status":"ok"' || { echo "ERROR: /health did not report ok."; exit 1; }
echo "PASS: frontend and /health respond at $public_url."

unauthenticated_status="$(curl --silent --output /dev/null --write-out '%{http_code}' "$public_url/api/rooms")"
[ "$unauthenticated_status" = "401" ] ||
  { echo "ERROR: unauthenticated API returned $unauthenticated_status, expected 401."; exit 1; }
websocket_status="$(curl --silent --output /dev/null --write-out '%{http_code}' --http1.1 --header 'Connection: Upgrade' --header 'Upgrade: websocket' --header 'Sec-WebSocket-Version: 13' --header 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' "$public_url/ws")"
[ "$websocket_status" = "401" ] ||
  { echo "ERROR: unauthenticated WebSocket path returned $websocket_status, expected 401."; exit 1; }
echo "PASS: unauthenticated HTTP and WebSocket access are rejected."

if [ -n "${WORKSHOP_PASSWORD:-}" ]; then
  cookie_file="$(mktemp)"
  response_file="$(mktemp)"
  trap 'rm -f "$cookie_file" "$response_file"' EXIT
  authenticated_status="$(
    docker exec -e WORKSHOP_PASSWORD="$WORKSHOP_PASSWORD" "$chat_tools_container" node -e 'process.stdout.write(JSON.stringify({password:process.env.WORKSHOP_PASSWORD}))' |
      curl --silent --output "$response_file" --write-out '%{http_code}' --cookie-jar "$cookie_file" --header 'Content-Type: application/json' --data-binary @- "$public_url/api/access/session"
  )"
  [ "$authenticated_status" = "200" ] ||
    { echo "ERROR: workshop password was rejected with HTTP $authenticated_status."; exit 1; }
  curl --fail --silent --show-error --cookie "$cookie_file" "$public_url/api/rooms" >/dev/null
  curl --fail --silent --show-error --cookie "$cookie_file" "$public_url/api/kafka" |
    docker exec -i "$chat_tools_container" node -e 'let input=""; process.stdin.on("data",c=>input+=c).on("end",()=>{const value=JSON.parse(input); if(value.topic!=="chat.messages" || !Array.isArray(value.lag) || value.lag.length!==3) process.exit(1)})'
  echo "PASS: authenticated API reports chat.messages with 3 partitions."
else
  echo "SKIP: export WORKSHOP_PASSWORD to verify authenticated access."
fi

echo "EC2 deployment verification passed."
