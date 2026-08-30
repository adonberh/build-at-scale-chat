# BUILD AT SCALE

TechNeeks workshop project.

> Build a chat app. Then invite 10,000 people.

## Quick start

```bash
git clone https://github.com/adonberh/build-at-scale-chat.git
cd build-at-scale-chat
cp .env.example .env
```

Replace the example `WORKSHOP_PASSWORD` value in `.env`, then run:

```bash
./scripts/doctor.sh
./scripts/local-up.sh
```

Open <http://localhost:3000>.

Health check: <http://localhost:3000/health>

Kafka UI: <http://localhost:8080>

Stop the local environment without deleting workshop data:

```bash
./scripts/local-down.sh
```

## Workshop progression

The default environment runs two chat-service replicas with PostgreSQL,
Kafka, WebSockets, and the React frontend. Set `KAFKA_ENABLED=false` to retain
the original process-local WebSocket behavior for the scaling exercise.
