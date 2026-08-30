# 01 — Local chat

Run these commands from the repository root.

## Install dependencies

```bash
npm install
```

Verified output ended with:

```text
found 0 vulnerabilities
```

## Start Version 1

```bash
./scripts/local-up.sh
```

Verified output included:

```text
Applied migration 001_initial.sql
Local:   http://localhost:5173/
chat-service chat-93b09993 listening on http://localhost:3001
```

The instance ID is generated at startup, so the `chat-93b09993` value changes
between runs.

Open <http://localhost:5173> and choose a display name. The backend API is at
<http://localhost:3001>.

## Run the tests

Keep PostgreSQL running, then use a second terminal:

```bash
npm test
```

Verified result:

```text
Test Files  1 passed (1)
Tests  3 passed (3)
```
