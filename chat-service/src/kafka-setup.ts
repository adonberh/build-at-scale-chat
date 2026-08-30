import { Kafka, logLevel } from "kafkajs";
import { CHAT_TOPIC } from "./kafka.js";

const brokers = (process.env.KAFKA_BROKERS ?? "kafka:9092").split(",");
const kafka = new Kafka({ clientId: "chat-topic-setup", brokers, logLevel: logLevel.WARN });
const admin = kafka.admin();

await admin.connect();
try {
  const created = await admin.createTopics({
    waitForLeaders: true,
    topics: [{ topic: CHAT_TOPIC, numPartitions: 3, replicationFactor: 1 }]
  });
  console.log(created
    ? `Created ${CHAT_TOPIC} with 3 partitions`
    : `${CHAT_TOPIC} already exists`);
} finally {
  await admin.disconnect();
}
