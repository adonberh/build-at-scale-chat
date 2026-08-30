export const profiles = {
  smoke: { messagesPerSecond: 1, duration: "15s", preAllocatedVUs: 1, maxVUs: 5 },
  baseline: { messagesPerSecond: 5, duration: "45s", preAllocatedVUs: 5, maxVUs: 20 },
  "10x": { messagesPerSecond: 50, duration: "45s", preAllocatedVUs: 25, maxVUs: 150 },
  "100x": { messagesPerSecond: 500, duration: "45s", preAllocatedVUs: 100, maxVUs: 1000 },
  spike: {
    startMessagesPerSecond: 5,
    duration: "45s",
    preAllocatedVUs: 500,
    maxVUs: 3000,
    stages: [
      { target: 5, duration: "10s" },
      { target: 3000, duration: "10s" },
      { target: 3000, duration: "15s" },
      { target: 5, duration: "10s" }
    ]
  }
};
