import http from "k6/http";
import { check } from "k6";
import { Counter, Rate } from "k6/metrics";
import { createSummary } from "./report.js";
import { newMessageId } from "./ids.js";
import { workshopAccess } from "./access.js";

export const successfulRequests = new Counter("successful_requests");
export const messagesSent = new Counter("messages_sent");
export const loadErrors = new Rate("load_errors");

export function arrivalRateOptions(profile) {
  return {
    summaryTrendStats: ["min", "med", "avg", "p(90)", "p(95)", "p(99)", "max"],
    scenarios: {
      messages: {
        executor: "constant-arrival-rate",
        rate: profile.messagesPerSecond,
        timeUnit: "1s",
        duration: profile.duration,
        preAllocatedVUs: profile.preAllocatedVUs,
        maxVUs: profile.maxVUs
      }
    },
    thresholds: { load_errors: ["rate<0.20"] }
  };
}

export function spikeOptions(profile) {
  return {
    summaryTrendStats: ["min", "med", "avg", "p(90)", "p(95)", "p(99)", "max"],
    scenarios: {
      messages: {
        executor: "ramping-arrival-rate",
        startRate: profile.startMessagesPerSecond,
        timeUnit: "1s",
        preAllocatedVUs: profile.preAllocatedVUs,
        maxVUs: profile.maxVUs,
        stages: profile.stages
      }
    },
    thresholds: { load_errors: ["rate<0.30"] }
  };
}

export function sendMessage() {
  const cookie = workshopAccess();
  const room = ["general", "build-help", "load-testing"][__ITER % 3];
  const id = newMessageId();
  messagesSent.add(1);
  const response = http.post(`${__ENV.BASE_URL}/api/rooms/${room}/messages`, JSON.stringify({
    id,
    userId: `load-user-${__VU}`,
    username: `Load user ${__VU}`,
    body: `Load message ${id}`
  }), { headers: { "Content-Type": "application/json", Cookie: cookie }, tags: { name: "create-message" } });
  const ok = check(response, { "message accepted": (result) => result.status === 201 });
  loadErrors.add(!ok);
  if (ok) successfulRequests.add(1);
}

export function summaryFor(profile) {
  return (data) => createSummary(data, {
    transport: "http",
    concurrentWebSocketConnections: 0,
    connectionCreationRatePerSecond: 0,
    messagesPerSecond: profile.messagesPerSecond ?? "ramped; see stages",
    duration: profile.duration,
    stages: profile.stages
  });
}
