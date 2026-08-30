import http from "k6/http";
import ws from "k6/ws";
import { check } from "k6";
import { Counter, Rate } from "k6/metrics";
import { createSummary } from "./lib/report.js";
import { newMessageId } from "./lib/ids.js";
import { workshopAccess } from "./lib/access.js";

const profile = {
  concurrentWebSocketConnections: 100,
  connectionCreationRatePerSecond: 10,
  messagesPerSecond: 20,
  duration: "50s",
  messageIntervalMs: 5000
};

const successfulConnections = new Counter("successful_connections");
const failedConnections = new Counter("failed_connections");
const messagesSent = new Counter("messages_sent");
const successfulRequests = new Counter("successful_requests");
const loadErrors = new Rate("load_errors");

export const options = {
  summaryTrendStats: ["min", "med", "avg", "p(90)", "p(95)", "p(99)", "max"],
  scenarios: {
    sockets: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { target: 100, duration: "10s" },
        { target: 100, duration: "30s" },
        { target: 0, duration: "10s" }
      ],
      gracefulRampDown: "2s"
    }
  },
  thresholds: { load_errors: ["rate<0.20"] }
};

export default function () {
  const cookie = workshopAccess();
  const websocketUrl = __ENV.BASE_URL.replace(/^http/, "ws") + "/ws";
  const response = ws.connect(websocketUrl, { headers: { Cookie: cookie } }, (socket) => {
    socket.on("open", () => {
      successfulConnections.add(1);
      socket.send(JSON.stringify({ type: "join", roomId: "general" }));
      socket.setInterval(() => {
        const id = newMessageId();
        messagesSent.add(1);
        const result = http.post(`${__ENV.BASE_URL}/api/rooms/general/messages`, JSON.stringify({
          id,
          userId: `ws-user-${__VU}`,
          username: `Socket ${__VU}`,
          body: `WebSocket scenario ${id}`
        }), { headers: { "Content-Type": "application/json", Cookie: cookie }, tags: { name: "websocket-message" } });
        const ok = result.status === 201;
        loadErrors.add(!ok);
        if (ok) successfulRequests.add(1);
      }, profile.messageIntervalMs);
    });
    socket.on("error", () => loadErrors.add(true));
    socket.setTimeout(() => socket.close(), 45000);
  });

  const connected = check(response, { "WebSocket upgraded": (result) => result?.status === 101 });
  if (!connected) {
    failedConnections.add(1);
    loadErrors.add(true);
  }
}

export function handleSummary(data) {
  return createSummary(data, { transport: "websocket+http", ...profile });
}
