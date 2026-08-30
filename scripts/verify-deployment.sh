#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
namespace="${1:-}"
if [ -z "$namespace" ]; then
  echo "Usage: WORKSHOP_PASSWORD=... ./scripts/verify-deployment.sh NAMESPACE"
  exit 1
fi
for command in kubectl curl node mktemp awk; do
  command -v "$command" >/dev/null || { echo "ERROR: '$command' is required."; exit 1; }
done

hostname="$(kubectl -n "$namespace" get service frontend -o jsonpath='{.status.loadBalancer.ingress[0].hostname}')"
if [ -z "$hostname" ]; then
  echo "ERROR: frontend does not have a public LoadBalancer hostname."
  exit 1
fi
base_url="http://$hostname"
echo "Public endpoint: $base_url"

curl --fail --silent --show-error "$base_url/" >/dev/null
health="$(curl --fail --silent --show-error "$base_url/health")"
node -e 'const value=JSON.parse(process.argv[1]); if(value.status!=="ok") process.exit(1)' "$health"
echo "PASS: frontend and public /health respond."

unauthenticated_status="$(curl --silent --output /dev/null --write-out '%{http_code}' "$base_url/api/rooms")"
if [ "$unauthenticated_status" != "401" ]; then
  echo "ERROR: unauthenticated /api/rooms returned $unauthenticated_status, expected 401."
  exit 1
fi
echo "PASS: unauthenticated protected API access is rejected."

if [ -n "${WORKSHOP_PASSWORD:-}" ]; then
  cookie_file="$(mktemp)"
  response_file="$(mktemp)"
  trap 'rm -f "$cookie_file" "$response_file"' EXIT
  authenticated_status="$(
    node -e 'process.stdout.write(JSON.stringify({password:process.env.WORKSHOP_PASSWORD}))' |
      curl --silent --output "$response_file" --write-out '%{http_code}' +        --cookie-jar "$cookie_file" --header 'Content-Type: application/json' +        --data-binary @- "$base_url/api/access/session"
  )"
  if [ "$authenticated_status" != "200" ]; then
    echo "ERROR: configured workshop password was rejected with HTTP $authenticated_status."
    exit 1
  fi
  curl --fail --silent --show-error --cookie "$cookie_file" "$base_url/api/rooms" >/dev/null
  echo "PASS: workshop password grants an authenticated session."
else
  echo "SKIP: WORKSHOP_PASSWORD is not exported; authenticated HTTP check was not run."
fi

kubectl -n "$namespace" rollout status deployment/chat-service --timeout=30s
chat_ready="$(kubectl -n "$namespace" get deployment chat-service -o jsonpath='{.status.readyReplicas}')"
[ "${chat_ready:-0}" = "2" ] || { echo "ERROR: expected 2 Ready chat-service replicas, found ${chat_ready:-0}."; exit 1; }
kubectl -n "$namespace" rollout status deployment/frontend --timeout=30s
frontend_ready="$(kubectl -n "$namespace" get deployment frontend -o jsonpath='{.status.readyReplicas}')"
[ "${frontend_ready:-0}" = "2" ] || { echo "ERROR: expected 2 Ready frontend replicas, found ${frontend_ready:-0}."; exit 1; }
kubectl -n "$namespace" rollout status statefulset/postgres --timeout=30s
kubectl -n "$namespace" rollout status statefulset/kafka --timeout=30s
kubectl -n "$namespace" wait --for=condition=complete job/kafka-setup --timeout=30s
echo "PASS: application, PostgreSQL, Kafka, and topic setup are Ready."

unbound_pvcs="$(kubectl -n "$namespace" get pvc --no-headers | awk '$2 != "Bound" { print }')"
if [ -n "$unbound_pvcs" ]; then
  echo "ERROR: one or more PVCs are not Bound:"
  echo "$unbound_pvcs"
  exit 1
fi
echo "PASS: all PVCs are Bound."

bad_pods="$(kubectl -n "$namespace" get pods --no-headers | awk '$3 ~ /^(CrashLoopBackOff|ImagePullBackOff|ErrImagePull|Pending)$/ { print }')"
if [ -n "$bad_pods" ]; then
  echo "ERROR: unhealthy pods detected:"
  echo "$bad_pods"
  exit 1
fi
echo "PASS: no CrashLoopBackOff, ImagePullBackOff, ErrImagePull, or Pending pods."
echo "Deployment verification passed."
