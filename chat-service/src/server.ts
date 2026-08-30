import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { monitorEventLoopDelay } from "node:perf_hooks";
import cors from "cors";
import express from "express";
import { createPool, type DatabasePool } from "./db.js";
import { CHAT_TOPIC, KafkaBridge } from "./kafka.js";
import { createMessage, getMessages } from "./messages.js";
import { listRooms } from "./rooms.js";
import { attachWebSockets } from "./websocket.js";
import { createWorkshopAccess } from "./access.js";

export function createChatServer(pool: DatabasePool, instanceId = process.env.INSTANCE_ID ?? `chat-${randomUUID().slice(0, 8)}`, workshopPassword = process.env.WORKSHOP_PASSWORD ?? "") {
  const app = express();
  const server = createServer(app);
  const access = createWorkshopAccess(workshopPassword);
  const realtime = attachWebSockets(server, instanceId, access.isAuthorized);
  const acceptedTimes: number[] = [];
  const eventLoopDelay = monitorEventLoopDelay({ resolution: 20 });
  eventLoopDelay.enable();
  let kafka: KafkaBridge | undefined;

  app.set("trust proxy", 1);
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: "16kb" }));

  app.get("/health", async (_request, response) => {
    try {
      await pool.query("SELECT 1");
      response.json({ status: "ok", database: "connected", instanceId });
    } catch {
      response.status(503).json({ status: "error", database: "disconnected", instanceId });
    }
  });

  app.get("/api/access/session", (request, response) => {
    if (!access.isAuthorized(request)) return response.status(401).json({ authenticated: false });
    response.json({ authenticated: true });
  });

  app.post("/api/access/session", (request, response) => {
    if (!access.authenticate(request, response)) return response.status(401).json({ error: "That workshop password is not correct." });
    response.json({ authenticated: true });
  });

  app.use("/api", access.requireHttp);

  app.get("/api/rooms", async (_request, response, next) => {
    try { response.json(await listRooms(pool)); } catch (error) { next(error); }
  });

  app.get("/api/rooms/:roomId/messages", async (request, response, next) => {
    try { response.json(await getMessages(pool, request.params.roomId)); } catch (error) { next(error); }
  });

  app.post("/api/rooms/:roomId/messages", async (request, response, next) => {
    try {
      const result = await createMessage(pool, request.params.roomId, request.body, instanceId);
      if (result.created) {
        acceptedTimes.push(Date.now());
      }
      // Publishing retries is intentional. Every instance deduplicates by the
      // stable message ID before broadcasting to its local sockets.
      if (kafka) await kafka.publish(result.message);
      else if (result.created) realtime.broadcast(result.message);
      response.status(result.created ? 201 : 200).json(result.message);
    } catch (error) { next(error); }
  });

  app.get("/api/stats", async (request, response, next) => {
    try {
    const cutoff = Date.now() - 1000;
    while (acceptedTimes[0] < cutoff) acceptedTimes.shift();
    const roomId = typeof request.query.roomId === "string" ? request.query.roomId : undefined;
    const memory = process.memoryUsage();
    const persisted = await pool.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM messages");
    response.json({
      instanceId,
      connectedClients: realtime.count(),
      connectedClientsInRoom: roomId ? realtime.countInRoom(roomId) : undefined,
      messagesPerSecond: acceptedTimes.length,
      persistedMessageCount: Number(persisted.rows[0].count),
      currentRoom: roomId ?? null,
      kafkaConnected: Boolean(kafka),
      processMemory: {
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        heapTotalBytes: memory.heapTotal
      },
      eventLoopLagMsP95: Number.isFinite(eventLoopDelay.percentile(95))
        ? Math.round(eventLoopDelay.percentile(95) / 1_000_000 * 100) / 100
        : 0
    });
    } catch (error) { next(error); }
  });

  app.get("/api/kafka", async (_request, response, next) => {
    try {
      response.json(kafka ? await kafka.debug() : {
        enabled: false,
        topic: CHAT_TOPIC,
        explanation: "V1 mode broadcasts only to sockets in this process."
      });
    } catch (error) { next(error); }
  });

  app.use((error: Error, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    const status = error.message === "room not found" ? 404 : 400;
    response.status(status).json({ error: error.message });
  });

  return {
    app,
    server,
    instanceId,
    realtime,
    async enableKafka(brokers: string[]) {
      kafka = new KafkaBridge({ brokers, instanceId, onMessage: realtime.broadcast });
      await kafka.start();
    },
    async close() {
      if (kafka) await kafka.stop();
      realtime.close();
      await pool.end();
    }
  };
}

if (process.env.NODE_ENV !== "test") {
  const port = Number(process.env.PORT ?? 3001);
  const pool = createPool();
  const chat = createChatServer(pool);
  const kafkaEnabled = process.env.KAFKA_ENABLED === "true";
  if (kafkaEnabled) {
    await chat.enableKafka((process.env.KAFKA_BROKERS ?? "kafka:9092").split(","));
  }
  chat.server.listen(port, () => console.log(
    `chat-service ${chat.instanceId} listening on http://localhost:${port} (${kafkaEnabled ? "Kafka fan-out" : "V1 local broadcast"})`
  ));
}
