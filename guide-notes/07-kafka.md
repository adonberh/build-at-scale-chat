# 07 — Kafka

Kafka was introduced only after the Version 1 cross-instance failure was made
observable in an integration test.

## The observed problem

Two chat-service processes shared PostgreSQL and each held its own WebSocket
clients in memory. A POST accepted by instance A reached A's socket, but a
client attached to instance B received nothing.

The test suite preserves this comparison. Its verified V1 assertion waited 400
ms for the remote delivery and confirmed that no message arrived.

The running application can also be placed in the old mode:

```bash
KAFKA_ENABLED=false CHAT_REPLICAS=2 ./scripts/local-up.sh
```

Verified `/api/kafka` output in that mode:

```json
{
  "enabled": false,
  "topic": "chat.messages",
  "explanation": "V1 mode broadcasts only to sockets in this process."
}
```

Restore Kafka fan-out mode with the normal startup command:

```bash
./scripts/local-up.sh
```

Verified startup included:

```text
Container build-at-scale-chat-kafka-1  Healthy
Container build-at-scale-chat-kafka-setup-1  Exited
Container build-at-scale-chat-chat-service-1  Healthy
Container build-at-scale-chat-chat-service-2  Healthy
Ready: http://localhost:3000
```

The one-shot `kafka-setup` container creates `chat.messages` with three
partitions before either chat instance starts.

## Message path

For every POST:

1. the stable message ID is generated or accepted;
2. the message is inserted into PostgreSQL;
3. an event containing that persisted message is published to `chat.messages`;
4. `roomId` is the Kafka key;
5. every chat instance consumes the event and broadcasts only to its own local
   sockets subscribed to that room.

Retries may republish an already-persisted ID. Each instance keeps a bounded
in-memory set of recently broadcast IDs, preventing an at-least-once Kafka
delivery from becoming an accidental duplicate on its local sockets. The
database still contains one row for that ID.

## Consumer groups: load balancing versus fan-out

Kafka sends each partition to only one member of a consumer group. If both chat
instances used one shared group, Kafka would load-balance events between them.
That is useful for dividing background work, but wrong for this chat broadcast:
the instance that did not receive the event could have interested sockets.

This implementation therefore gives every instance its own group:

```text
chat-instance-<instance-id>
```

Each group receives every partition. Within a group there is one consumer in
this workshop version. This creates fan-out across chat instances while
retaining ordered consumption within each room's partition.

## Inspect events, offsets, consumers, and lag

First create a message in the UI or through the API, then run:

```bash
./scripts/kafka-debug.sh 6
```

The verified output sampled both live instances. For the same final `backend`
event it showed two different consumer groups:

```text
chat-instance-chat-701ff976
chat-instance-chat-08ec6dfd
```

Both showed:

```json
{
  "messageId": "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee2",
  "roomId": "backend",
  "topic": "chat.messages",
  "partition": 0,
  "offset": "1"
}
```

The preceding `backend` message was observed at partition 0, offset 0. This
verified that the shared `roomId` key kept those room events on one partition
and that their offsets increased in intended order.

All three partitions reported zero lag after processing:

```text
partition 0: currentOffset 2, endOffset 2, lag 0
partition 1: currentOffset 3, endOffset 3, lag 0
partition 2: currentOffset 0, endOffset 0, lag 0
```

The debug API is `GET /api/kafka`. Its response includes topic, producer client,
consumer, group, recent deliveries, partition offsets, and calculated lag.

## Tests

The verified command was:

```bash
KAFKA_BROKERS=localhost:9094 DATABASE_URL=postgres://chat:chat@localhost:5433/chat npm test
```

Verified result:

```text
✓ tests/chat.test.ts (5 tests)
Test Files  1 passed (1)
Tests  5 passed (5)
```

The Kafka test verified:

- clients connected to different service instances received the same ID;
- that ID remained stable and persisted in PostgreSQL history;
- two messages for one room arrived on the same partition;
- their Kafka offsets increased in send order.
