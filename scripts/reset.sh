#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
echo "Resetting the workshop environment and deleting its PostgreSQL volume..."
docker compose down -v --remove-orphans
echo "Reset complete. Run ./scripts/local-up.sh to create a clean environment."
