#!/usr/bin/env bash
set -u

cd "$(dirname "$0")/.."
namespace="${1:-}"
if [ -z "$namespace" ]; then
  echo "Usage: ./scripts/diagnose.sh NAMESPACE"
  exit 1
fi

echo "== Pods =="
kubectl -n "$namespace" get pods -o wide
echo "== Services =="
kubectl -n "$namespace" get services
echo "== Persistent volume claims =="
kubectl -n "$namespace" get pvc
echo "== Recent events =="
kubectl -n "$namespace" get events --sort-by=.lastTimestamp | tail -n 40
for component in chat-service kafka postgres; do
  echo "== $component logs =="
  kubectl -n "$namespace" logs -l "app=$component" --all-containers --prefix --tail=100 2>&1 || true
done
