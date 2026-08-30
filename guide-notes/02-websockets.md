# 02 — WebSockets

Version 1 keeps subscribed WebSocket clients in the memory of one chat-service
process. The browser connects to:

```text
ws://localhost:3001/ws
```

The one-instance WebSocket behavior is covered by the integration test suite:

```bash
npm test
```

Verified result:

```text
✓ tests/chat.test.ts (3 tests)
Test Files  1 passed (1)
Tests  3 passed (3)
```

The verified browser flow joined `general`, displayed the generated instance
ID, sent `Final browser verification`, and displayed that message live with no
browser console errors.

No multi-instance delivery is implemented in Version 1. Kafka is not present.
