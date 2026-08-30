#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
namespace="${1:-build-at-scale}"
component="${2:-chat-service}"
case "$component" in
  chat-service|frontend) target="deployment/$component" ;;
  postgres|kafka) target="statefulset/$component" ;;
  kafka-setup) target="job/$component" ;;
  *) echo "Usage: ./scripts/logs.sh NAMESPACE [chat-service|frontend|postgres|kafka|kafka-setup]"; exit 1 ;;
esac
kubectl -n "$namespace" logs "$target" --all-containers --tail=150
