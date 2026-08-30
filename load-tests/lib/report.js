function metricValue(data, name, field, fallback = 0) {
  return data.metrics[name]?.values?.[field] ?? fallback;
}

function rounded(value) {
  return Math.round(Number(value) * 100) / 100;
}

export function createSummary(data, workload) {
  const latencyMetric = data.metrics.http_req_duration ? "http_req_duration" : "ws_connecting";
  const result = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    team: __ENV.TEAM,
    scenario: __ENV.SCENARIO,
    target: __ENV.BASE_URL,
    workload,
    results: {
      successfulConnections: metricValue(data, "successful_connections", "count"),
      failedConnections: metricValue(data, "failed_connections", "count"),
      messagesSent: metricValue(data, "messages_sent", "count"),
      successfulRequests: metricValue(data, "successful_requests", "count"),
      requestsPerSecond: rounded(metricValue(data, "http_reqs", "rate")),
      messagesPerSecond: rounded(metricValue(data, "messages_sent", "rate")),
      p50Ms: rounded(metricValue(data, latencyMetric, "med")),
      p95Ms: rounded(metricValue(data, latencyMetric, "p(95)")),
      p99Ms: rounded(metricValue(data, latencyMetric, "p(99)")),
      errorRate: rounded(metricValue(data, "load_errors", "rate") * 100)
    }
  };

  const r = result.results;
  const lines = [
    "",
    `BUILD AT SCALE load result — ${result.team} / ${result.scenario}`,
    `Target: ${result.target}`,
    `Workload: ${JSON.stringify(workload)}`,
    `Successful connections: ${r.successfulConnections}`,
    `Failed connections:     ${r.failedConnections}`,
    `Messages sent:          ${r.messagesSent}`,
    `Requests/sec:           ${r.requestsPerSecond}`,
    `Messages/sec:           ${r.messagesPerSecond}`,
    `Latency p50/p95/p99:    ${r.p50Ms} / ${r.p95Ms} / ${r.p99Ms} ms`,
    `Error rate:             ${r.errorRate}%`,
    `JSON result:            ${__ENV.OUTPUT_PATH}`,
    ""
  ];

  return {
    stdout: lines.join("\n"),
    [__ENV.OUTPUT_PATH]: JSON.stringify(result, null, 2)
  };
}

