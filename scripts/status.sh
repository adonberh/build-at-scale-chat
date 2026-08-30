#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
namespace="${1:-build-at-scale}"
kubectl -n "$namespace" get pods -o wide
kubectl -n "$namespace" get deployments,statefulsets
kubectl -n "$namespace" get services
kubectl -n "$namespace" get jobs
