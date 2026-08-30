#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
namespace="${1:-}"
if [ -z "$namespace" ] || [ -z "${WORKSHOP_PASSWORD:-}" ]; then
  echo "Usage: WORKSHOP_PASSWORD=... ./scripts/set-workshop-password.sh NAMESPACE"
  exit 1
fi
encoded_workshop_password="$(printf '%s' "$WORKSHOP_PASSWORD" | base64 | tr -d '\n')"
kubectl -n "$namespace" patch secret workshop-secrets --type merge \
  -p "{\"data\":{\"workshop-password\":\"$encoded_workshop_password\"}}" >/dev/null
kubectl -n "$namespace" rollout restart deployment/chat-service
kubectl -n "$namespace" rollout status deployment/chat-service --timeout=5m
echo "Workshop password rotated; existing workshop sessions are now invalid."
