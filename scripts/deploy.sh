#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
namespace="${1:-}"
if [ -z "$namespace" ]; then
  echo "Usage: WORKSHOP_PASSWORD=... ./scripts/deploy.sh NAMESPACE"
  exit 1
fi
if [ -z "${WORKSHOP_PASSWORD:-}" ]; then
  echo "ERROR: export WORKSHOP_PASSWORD before deploying. Its value will not be printed."
  exit 1
fi
for command in aws kubectl docker openssl sed base64; do
  command -v "$command" >/dev/null || { echo "ERROR: '$command' is required."; exit 1; }
done

region="${AWS_REGION:-eu-west-2}"
cluster="${EKS_CLUSTER:-build-at-scale}"
account_id="$(aws sts get-caller-identity --query Account --output text)"
registry="${ECR_REGISTRY:-${account_id}.dkr.ecr.${region}.amazonaws.com}"
chat_repository="${CHAT_ECR_REPOSITORY:-build-at-scale-chat-service}"
frontend_repository="${FRONTEND_ECR_REPOSITORY:-build-at-scale-frontend}"
image_tag="${IMAGE_TAG:-$(date -u +%Y%m%dT%H%M%SZ)}"
chat_image="${registry}/${chat_repository}:${image_tag}"
frontend_image="${registry}/${frontend_repository}:${image_tag}"

current_context="$(kubectl config current-context)"
if [[ "$current_context" != *"$cluster"* ]]; then
  echo "ERROR: kubectl context '$current_context' does not appear to target '$cluster'."
  echo "Run: aws eks update-kubeconfig --region $region --name $cluster"
  exit 1
fi
ready_nodes="$(kubectl get nodes --no-headers 2>/dev/null | awk '$2 == "Ready" { count++ } END { print count+0 }')"
if [ "$ready_nodes" -lt 2 ]; then
  echo "ERROR: expected 2 Ready worker nodes, found $ready_nodes. Nothing was deployed."
  exit 1
fi
for repository in "$chat_repository" "$frontend_repository"; do
  if ! aws ecr describe-repositories --region "$region" --repository-names "$repository" >/dev/null 2>&1; then
    echo "ERROR: ECR repository '$repository' does not exist in $region."
    echo "Create it externally or set CHAT_ECR_REPOSITORY/FRONTEND_ECR_REPOSITORY."
    exit 1
  fi
done

echo "Building and pushing application images..."
aws ecr get-login-password --region "$region" | docker login --username AWS --password-stdin "$registry" >/dev/null
docker buildx version >/dev/null || { echo "ERROR: Docker Buildx is required."; exit 1; }
image_platform="${IMAGE_PLATFORM:-linux/amd64}"
docker buildx build --platform "$image_platform" -f chat-service/Dockerfile -t "$chat_image" --push .
docker buildx build --platform "$image_platform" -f frontend/Dockerfile -t "$frontend_image" --push .

kubectl create namespace "$namespace" --dry-run=client -o yaml | kubectl apply -f -
deployment_diagnostics() {
  echo "Deployment failed. Current workload state:"
  kubectl -n "$namespace" get pods -o wide 2>/dev/null || true
  echo "Recent namespace events:"
  kubectl -n "$namespace" get events --sort-by=.lastTimestamp 2>/dev/null | tail -n 30 || true
}
trap deployment_diagnostics ERR
if ! kubectl -n "$namespace" get secret workshop-secrets >/dev/null 2>&1; then
  database_password="${DATABASE_PASSWORD:-$(openssl rand -hex 24)}"
  database_url="postgres://chat:${database_password}@postgres:5432/chat"
  kubectl -n "$namespace" create secret generic workshop-secrets \
    --from-literal=workshop-password="$WORKSHOP_PASSWORD" \
    --from-literal=database-password="$database_password" \
    --from-literal=database-url="$database_url"
  echo "Created workshop-secrets (values not displayed)."
else
  encoded_workshop_password="$(printf '%s' "$WORKSHOP_PASSWORD" | base64 | tr -d '\n')"
  kubectl -n "$namespace" patch secret workshop-secrets --type merge \
    -p "{\"data\":{\"workshop-password\":\"$encoded_workshop_password\"}}" >/dev/null
  echo "Reusing database credentials and updating the workshop password (value not displayed)."
fi

echo "Deploying private PostgreSQL and Kafka..."
kubectl -n "$namespace" apply -f k8s/postgres.yaml -f k8s/kafka.yaml
kubectl -n "$namespace" rollout status statefulset/postgres --timeout=5m
kubectl -n "$namespace" rollout status statefulset/kafka --timeout=5m

echo "Creating Kafka topic..."
kubectl -n "$namespace" delete job kafka-setup --ignore-not-found
sed "s|CHAT_IMAGE_PLACEHOLDER|$chat_image|g" k8s/kafka-setup-job.yaml | kubectl -n "$namespace" apply -f -
kubectl -n "$namespace" wait --for=condition=complete job/kafka-setup --timeout=3m

echo "Deploying two chat and two frontend replicas..."
sed "s|CHAT_IMAGE_PLACEHOLDER|$chat_image|g" k8s/chat-deployment.yaml | kubectl -n "$namespace" apply -f -
kubectl -n "$namespace" apply -f k8s/chat-service.yaml
sed "s|FRONTEND_IMAGE_PLACEHOLDER|$frontend_image|g" k8s/frontend.yaml | kubectl -n "$namespace" apply -f -
kubectl -n "$namespace" rollout status deployment/chat-service --timeout=5m
kubectl -n "$namespace" rollout status deployment/frontend --timeout=5m

if [ -n "${ACM_CERTIFICATE_ARN:-}" ]; then
  kubectl -n "$namespace" annotate service frontend --overwrite \
    service.beta.kubernetes.io/aws-load-balancer-ssl-cert="$ACM_CERTIFICATE_ARN" \
    service.beta.kubernetes.io/aws-load-balancer-ssl-ports="443" \
    service.beta.kubernetes.io/aws-load-balancer-backend-protocol="tcp"
  kubectl -n "$namespace" patch service frontend --type='json' \
    -p='[{"op":"add","path":"/spec/ports/-","value":{"name":"https","port":443,"protocol":"TCP","targetPort":80}}]'
fi

echo "Waiting for the public load balancer hostname..."
load_balancer_hostname=""
for attempt in $(seq 1 60); do
  load_balancer_hostname="$(kubectl -n "$namespace" get service frontend -o jsonpath='{.status.loadBalancer.ingress[0].hostname}' 2>/dev/null || true)"
  [ -n "$load_balancer_hostname" ] && break
  sleep 10
done
if [ -z "$load_balancer_hostname" ]; then
  echo "ERROR: no load balancer hostname was assigned within 10 minutes."
  exit 1
fi
trap - ERR
echo "Public load balancer: http://$load_balancer_hostname"
