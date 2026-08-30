#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
echo "Stopping the workshop environment..."
docker compose down --remove-orphans
echo "Stopped. PostgreSQL data was preserved."
