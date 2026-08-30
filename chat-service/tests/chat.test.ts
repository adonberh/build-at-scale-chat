import { once } from "node:events";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createPool } from "../src/db.js";
import { createChatServer } from "../src/server.js";
import { selectMigrationFiles } from "../src/migration-files.js";

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "postgres://chat:chat@localhost:5433/chat";
const workshopPassword = "test-workshop-password";
const pool = createPool(databaseUrl);
const chat = createChatServer(pool, "test-instance", workshopPassword);
const api = request.agent(chat.app);
let baseUrl: string;

beforeAll(async () => {
  await pool.query("DELETE FROM messages");
  chat.server.listen(0);
  await once(chat.server, "listening");
  const address = chat.server.address();
  if (!address || typeof address === "string") throw new Error("test server did not start");
  baseUrl = `http://127.0.0.1:${address.port}`;
  await api.post("/api/access/session").send({ password: workshopPassword }).expect(200);
});

afterAll(async () => {
  chat.realtime.close();
  chat.server.close();
  await pool.end();
});

describe("Chat service progression", () => {
  it("ignores macOS metadata and non-numbered files when selecting migrations", () => {
    expect(selectMigrationFiles([
      "002_workshop_commons.sql", "._001_initial.sql", ".DS_Store", "notes.sql", "001_initial.sql"
    ])).toEqual(["001_initial.sql", "002_workshop_commons.sql"]);
  });

  it("reports health and its instance ID", async () => {
    const response = await request(chat.app).get("/health").expect(200);
    expect(response.body).toEqual({ status: "ok", database: "connected", instanceId: "test-instance" });
  });

  it("rejects unauthenticated HTTP and WebSocket access and accepts only the configured password", async () => {
    await request(chat.app).get("/api/rooms").expect(401);
    await request(chat.app).post("/api/access/session").send({ password: "wrong" }).expect(401);
    await rejectedSocket(baseUrl);
    const session = request.agent(chat.app);
    await session.post("/api/access/session").send({ password: workshopPassword }).expect(200);
    await session.get("/api/access/session").expect(200, { authenticated: true });
    await session.get("/api/rooms").expect(200);
  });

  it("lists the five Workshop Commons rooms in workshop order", async () => {
    const response = await api.get("/api/rooms").expect(200);
    expect(response.body.map((room: { id: string }) => room.id)).toEqual([
      "lobby", "general", "build-help", "load-testing", "agents"
    ]);
    expect(response.body.every((room: { purpose: string }) => room.purpose.length > 0)).toBe(true);
  });

  it("creates, persists, and retrieves a message with a stable ID", async () => {
    const id = randomUUID();
    const input = { id, userId: "user-1", username: "Ada", body: "Hello from the test" };
    const created = await api.post("/api/rooms/general/messages").send(input).expect(201);
    expect(created.body.id).toBe(id);
    expect(created.body.debug.acceptedByInstanceId).toBe("test-instance");

    const retried = await api.post("/api/rooms/general/messages").send(input).expect(200);
    expect(retried.body.id).toBe(id);

    const history = await api.get("/api/rooms/general/messages").expect(200);
    expect(history.body.filter((message: { id: string }) => message.id === id)).toHaveLength(1);
    const persisted = await pool.query("SELECT id FROM messages WHERE id = $1", [id]);
    expect(persisted.rowCount).toBe(1);
  });

  it("broadcasts messages between two WebSocket users on one instance", async () => {
    const cookie = await accessCookie(baseUrl);
    const first = new WebSocket(baseUrl.replace("http", "ws") + "/ws", { headers: { cookie } });
    const second = new WebSocket(baseUrl.replace("http", "ws") + "/ws", { headers: { cookie } });
    await Promise.all([once(first, "open"), once(second, "open")]);
    first.send(JSON.stringify({ type: "join", roomId: "build-help" }));
    second.send(JSON.stringify({ type: "join", roomId: "build-help" }));
    await Promise.all([waitForType(first, "joined"), waitForType(second, "joined")]);

    const receivedByFirst = waitForType(first, "message");
    const receivedBySecond = waitForType(second, "message");
    const sent = await api.post("/api/rooms/build-help/messages")
      .send({ userId: "user-2", username: "Grace", body: "One local broadcast" }).expect(201);
    expect((await receivedByFirst).message.id).toBe(sent.body.id);
    expect((await receivedBySecond).message.id).toBe(sent.body.id);
    first.close();
    second.close();
  });

  it("makes the Version 1 cross-instance delivery gap observable", async () => {
    const firstPool = createPool(databaseUrl);
    const secondPool = createPool(databaseUrl);
    const firstServer = createChatServer(firstPool, "v1-instance-a", workshopPassword);
    const secondServer = createChatServer(secondPool, "v1-instance-b", workshopPassword);
    const firstUrl = await listen(firstServer.server);
    const secondUrl = await listen(secondServer.server);
    const firstCookie = await accessCookie(firstUrl);
    const secondCookie = await accessCookie(secondUrl);
    const firstSocket = await joinedSocket(firstUrl, "lobby", firstCookie);
    const secondSocket = await joinedSocket(secondUrl, "lobby", secondCookie);

    const localDelivery = waitForType(firstSocket, "message");
    const remoteDelivery = messageWithin(secondSocket, 400);
    await request(firstUrl).post("/api/rooms/lobby/messages").set("Cookie", firstCookie)
      .send({ userId: "v1-observer", username: "V1", body: "Local memory cannot cross processes" }).expect(201);

    expect((await localDelivery).message.debug.acceptedByInstanceId).toBe("v1-instance-a");
    expect(await remoteDelivery).toBe(false);

    firstSocket.close();
    secondSocket.close();
    firstServer.realtime.close();
    secondServer.realtime.close();
    firstServer.server.close();
    secondServer.server.close();
    await firstPool.end();
    await secondPool.end();
  });

  it("fans one room message out through Kafka to clients on different instances", async () => {
    const brokers = (process.env.KAFKA_BROKERS ?? "localhost:9094").split(",");
    const firstPool = createPool(databaseUrl);
    const secondPool = createPool(databaseUrl);
    const firstServer = createChatServer(firstPool, `kafka-a-${randomUUID().slice(0, 8)}`, workshopPassword);
    const secondServer = createChatServer(secondPool, `kafka-b-${randomUUID().slice(0, 8)}`, workshopPassword);
    await firstServer.enableKafka(brokers);
    await secondServer.enableKafka(brokers);
    const firstUrl = await listen(firstServer.server);
    const secondUrl = await listen(secondServer.server);
    const firstCookie = await accessCookie(firstUrl);
    const secondCookie = await accessCookie(secondUrl);
    const firstSocket = await joinedSocket(firstUrl, "general", firstCookie);
    const secondSocket = await joinedSocket(secondUrl, "general", secondCookie);
    const id = randomUUID();

    const firstDelivery = waitForType(firstSocket, "message");
    const secondDelivery = waitForType(secondSocket, "message");
    await request(firstUrl).post("/api/rooms/general/messages").set("Cookie", firstCookie)
      .send({ id, userId: "kafka-observer", username: "Kafka", body: "Cross-instance fan-out" }).expect(201);
    const [onFirst, onSecond] = await Promise.all([firstDelivery, secondDelivery]);
    expect(onFirst.message.id).toBe(id);
    expect(onSecond.message.id).toBe(id);
    expect(onFirst.message.debug.kafka.topic).toBe("chat.messages");
    expect(onSecond.message.debug.kafka.topic).toBe("chat.messages");

    const orderedBodies = ["Room order one", "Room order two"];
    const receivedInOrder = collectMessages(secondSocket, 2);
    for (const body of orderedBodies) {
      await request(firstUrl).post("/api/rooms/general/messages").set("Cookie", firstCookie)
        .send({ userId: "order-observer", username: "Order", body }).expect(201);
    }
    const orderedMessages = await receivedInOrder;
    expect(orderedMessages.map((event) => event.message.body)).toEqual(orderedBodies);
    expect(orderedMessages[0].message.debug.kafka.partition).toBe(orderedMessages[1].message.debug.kafka.partition);
    expect(Number(orderedMessages[1].message.debug.kafka.offset)).toBeGreaterThan(Number(orderedMessages[0].message.debug.kafka.offset));

    const history = await request(secondUrl).get("/api/rooms/general/messages").set("Cookie", secondCookie).expect(200);
    expect(history.body.some((message: { id: string }) => message.id === id)).toBe(true);

    firstSocket.close();
    secondSocket.close();
    firstServer.server.close();
    secondServer.server.close();
    await firstServer.close();
    await secondServer.close();
  }, 20_000);
});

function waitForType(socket: WebSocket, type: string): Promise<any> {
  return new Promise((resolve) => {
    const listener = (raw: WebSocket.RawData) => {
      const event = JSON.parse(raw.toString());
      if (event.type === type) {
        socket.off("message", listener);
        resolve(event);
      }
    };
    socket.on("message", listener);
  });
}

async function listen(server: typeof chat.server) {
  server.listen(0);
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server did not start");
  return `http://127.0.0.1:${address.port}`;
}

async function joinedSocket(base: string, roomId: string, cookie: string) {
  const socket = new WebSocket(base.replace("http", "ws") + "/ws", { headers: { cookie } });
  await once(socket, "open");
  socket.send(JSON.stringify({ type: "join", roomId }));
  await waitForType(socket, "joined");
  return socket;
}

async function accessCookie(base: string) {
  const response = await request(base).post("/api/access/session").send({ password: workshopPassword }).expect(200);
  return response.headers["set-cookie"][0].split(";")[0];
}

async function rejectedSocket(base: string) {
  const socket = new WebSocket(base.replace("http", "ws") + "/ws");
  await new Promise<void>((resolve, reject) => {
    socket.once("unexpected-response", (_request, response) => response.statusCode === 401 ? resolve() : reject(new Error(`expected 401, got ${response.statusCode}`)));
    socket.once("open", () => reject(new Error("unauthenticated WebSocket opened")));
    socket.once("error", () => undefined);
  });
}

function messageWithin(socket: WebSocket, milliseconds: number): Promise<boolean> {
  return Promise.race([
    waitForType(socket, "message").then(() => true),
    new Promise<false>((resolve) => setTimeout(() => resolve(false), milliseconds))
  ]);
}

function collectMessages(socket: WebSocket, count: number): Promise<any[]> {
  return new Promise((resolve) => {
    const events: any[] = [];
    const listener = (raw: WebSocket.RawData) => {
      const event = JSON.parse(raw.toString());
      if (event.type !== "message") return;
      events.push(event);
      if (events.length === count) {
        socket.off("message", listener);
        resolve(events);
      }
    };
    socket.on("message", listener);
  });
}
