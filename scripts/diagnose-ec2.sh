#!/usr/bin/env bash
set -u
cd "$(dirname "$0")/.."
docker compose ps
docker compose logs --tail=120 frontend chat-service kafka postgres kafka-setup
docker system df
