# Kafka

The Compose stack includes a KRaft broker, a one-shot topic setup job, and
[Kafbat UI](https://ui.docs.kafbat.io/) on <http://localhost:8080>.

The UI connects to the internal listener `kafka:9092` and lists the workshop
cluster, `chat.messages`, consumer groups, offsets, and lag. Change the host
port with `KAFKA_UI_PORT` in `.env`.

