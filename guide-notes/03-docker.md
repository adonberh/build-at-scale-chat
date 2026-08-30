# 03 — Docker

Run all commands from the repository root.

## Check the machine

```bash
./scripts/doctor.sh
```

Verified output:

```text
OK: Docker daemon is running.
OK: Docker Compose is available.
OK: port 3000 is the workshop frontend URL.
Preflight passed.
```

If another Docker container owns port 3000, the check names it and stops before
the workshop environment is changed.

## Prove a clean start

The following command deletes the workshop PostgreSQL volume. It was run before
the verified startup below:

```bash
docker compose down -v
```

Verified output included:

```text
Volume build-at-scale-chat_chat-postgres-data  Removed
Network build-at-scale-chat_default  Removed
```

Start the complete environment:

```bash
./scripts/local-up.sh
```

Verified output ended with:

```text
Container build-at-scale-chat-postgres-1  Healthy
Container build-at-scale-chat-chat-service-1  Healthy
Container build-at-scale-chat-frontend-1  Started
Waiting for the complete application to become healthy...
Ready: http://localhost:3000
Health: http://localhost:3000/health
```

Open <http://localhost:3000>.

## Inspect container health

```bash
docker compose ps
```

Verified state:

```text
build-at-scale-chat-chat-service-1   running (healthy)
build-at-scale-chat-frontend-1       running (healthy)   0.0.0.0:3000->80/tcp
build-at-scale-chat-postgres-1       running (healthy)   0.0.0.0:5433->5432/tcp
```

## Run integration tests

With the environment running and npm dependencies installed:

```bash
DATABASE_URL=postgres://chat:chat@localhost:5433/chat npm test
```

Verified result:

```text
✓ tests/chat.test.ts (3 tests)
Test Files  1 passed (1)
Tests  3 passed (3)
```

## Stop while preserving messages

```bash
./scripts/local-down.sh
```

Verified output ended with:

```text
Stopped. PostgreSQL data was preserved.
```

## Reset all workshop data

```bash
./scripts/reset.sh
```

Verified output ended with:

```text
Volume build-at-scale-chat_chat-postgres-data  Removed
Reset complete. Run ./scripts/local-up.sh to create a clean environment.
```

After reset, `./scripts/local-up.sh` was run again successfully and all three
services returned to healthy state. Kafka is not part of this environment.
