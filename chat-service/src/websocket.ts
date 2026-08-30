import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import type { Message } from "./messages.js";

type Client = { socket: WebSocket; roomId?: string };

export function attachWebSockets(server: Server, instanceId: string, isAuthorized: (request: import("node:http").IncomingMessage) => boolean) {
  const websocketServer = new WebSocketServer({ noServer: true });
  const clients = new Set<Client>();

  server.on("upgrade", (request, socket, head) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (path !== "/ws") return socket.destroy();
    if (!isAuthorized(request)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      return socket.destroy();
    }
    websocketServer.handleUpgrade(request, socket, head, (ws) => websocketServer.emit("connection", ws, request));
  });

  websocketServer.on("connection", (socket) => {
    const client: Client = { socket };
    const connectionId = `conn-${randomUUID().slice(0, 8)}`;
    clients.add(client);
    socket.send(JSON.stringify({ type: "connected", instanceId, connectionId }));
    socket.on("message", (raw) => {
      try {
        const event = JSON.parse(raw.toString());
        if (event.type === "join" && typeof event.roomId === "string") {
          client.roomId = event.roomId;
          socket.send(JSON.stringify({ type: "joined", roomId: event.roomId, instanceId, connectionId }));
        }
      } catch {
        socket.send(JSON.stringify({ type: "error", message: "invalid JSON" }));
      }
    });
    socket.on("close", () => clients.delete(client));
  });

  return {
    broadcast(message: Message) {
      const event = JSON.stringify({ type: "message", message });
      for (const client of clients) {
        if (client.roomId === message.roomId && client.socket.readyState === WebSocket.OPEN) client.socket.send(event);
      }
    },
    count: () => clients.size,
    countInRoom: (roomId: string) => [...clients].filter((client) => client.roomId === roomId).length,
    close: () => websocketServer.close()
  };
}
