import { Kafka, logLevel, Partitioners, type Consumer, type Producer } from "kafkajs";
import type { Message } from "./messages.js";

export const CHAT_TOPIC = "chat.messages";

export type KafkaDelivery = {
  messageId: string;
  roomId: string;
  topic: string;
  partition: number;
  offset: string;
  consumerId: string;
  receivedAt: string;
};

export type KafkaDebug = {
  enabled: boolean;
  topic: string;
  clientId: string;
  consumerId: string;
  groupId: string;
  recentDeliveries: KafkaDelivery[];
  lag: Array<{ partition: number; currentOffset: string; endOffset: string; lag: number }>;
};

type KafkaBridgeOptions = {
  brokers: string[];
  instanceId: string;
  onMessage: (message: Message) => void;
};

export class KafkaBridge {
  private readonly kafka: Kafka;
  private readonly producer: Producer;
  private readonly consumer: Consumer;
  private readonly clientId: string;
  private readonly consumerId: string;
  private readonly groupId: string;
  private readonly onMessage: (message: Message) => void;
  private readonly recentDeliveries: KafkaDelivery[] = [];
  private readonly seenMessageIds = new Set<string>();

  constructor(options: KafkaBridgeOptions) {
    this.clientId = `chat-producer-${options.instanceId}`;
    this.consumerId = `chat-consumer-${options.instanceId}`;
    // A unique group per service instance creates fan-out. Using one shared
    // group here would load-balance partitions and reproduce missing broadcasts.
    this.groupId = `chat-instance-${options.instanceId}`;
    this.onMessage = options.onMessage;
    this.kafka = new Kafka({ clientId: this.clientId, brokers: options.brokers, logLevel: logLevel.WARN });
    this.producer = this.kafka.producer({
      allowAutoTopicCreation: false,
      createPartitioner: Partitioners.DefaultPartitioner
    });
    this.consumer = this.kafka.consumer({ groupId: this.groupId });
  }

  async start() {
    const admin = this.kafka.admin();
    await admin.connect();
    const topics = await admin.listTopics();
    if (!topics.includes(CHAT_TOPIC)) {
      await admin.createTopics({
        waitForLeaders: true,
        topics: [{ topic: CHAT_TOPIC, numPartitions: 3, replicationFactor: 1 }]
      });
    }
    await admin.disconnect();

    await this.producer.connect();
    await this.consumer.connect();
    await this.consumer.subscribe({ topic: CHAT_TOPIC, fromBeginning: false });
    await this.consumer.run({
      eachMessage: async ({ topic, partition, message }) => {
        if (!message.value) return;
        const chatMessage = JSON.parse(message.value.toString()) as Message;
        const delivery: KafkaDelivery = {
          messageId: chatMessage.id,
          roomId: chatMessage.roomId,
          topic,
          partition,
          offset: message.offset,
          consumerId: this.consumerId,
          receivedAt: new Date().toISOString()
        };
        this.recentDeliveries.unshift(delivery);
        this.recentDeliveries.splice(20);

        if (this.seenMessageIds.has(chatMessage.id)) return;
        this.seenMessageIds.add(chatMessage.id);
        if (this.seenMessageIds.size > 10_000) {
          const oldest = this.seenMessageIds.values().next().value;
          if (oldest) this.seenMessageIds.delete(oldest);
        }
        this.onMessage({
          ...chatMessage,
          debug: {
            ...chatMessage.debug,
            kafka: { topic, partition, offset: message.offset, consumerId: this.consumerId }
          }
        });
      }
    });
  }

  async publish(message: Message) {
    await this.producer.send({
      topic: CHAT_TOPIC,
      messages: [{ key: message.roomId, value: JSON.stringify(message) }]
    });
  }

  async debug(): Promise<KafkaDebug> {
    const admin = this.kafka.admin();
    await admin.connect();
    try {
      const endOffsets = await admin.fetchTopicOffsets(CHAT_TOPIC);
      const groupOffsets = await admin.fetchOffsets({ groupId: this.groupId, topics: [CHAT_TOPIC] });
      const currentByPartition = new Map(
        (groupOffsets[0]?.partitions ?? []).map((item) => [item.partition, item.offset])
      );
      return {
        enabled: true,
        topic: CHAT_TOPIC,
        clientId: this.clientId,
        consumerId: this.consumerId,
        groupId: this.groupId,
        recentDeliveries: this.recentDeliveries,
        lag: endOffsets.map((end) => {
          const reportedOffset = currentByPartition.get(end.partition) ?? "0";
          const currentOffset = reportedOffset === "-1" ? "0" : reportedOffset;
          return {
            partition: end.partition,
            currentOffset,
            endOffset: end.offset,
            lag: Math.max(0, Number(end.offset) - Number(currentOffset))
          };
        })
      };
    } finally {
      await admin.disconnect();
    }
  }

  async stop() {
    await this.consumer.disconnect();
    await this.producer.disconnect();
  }
}
