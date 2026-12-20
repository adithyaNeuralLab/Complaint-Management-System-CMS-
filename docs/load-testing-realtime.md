# Real-Time Collaboration Load-Testing & Scaling Guide (v4.7.0)

This guide covers load-testing the Socket.IO real-time collaboration hub (`backend/services/collab/socketHub.ts`), SSE fallback, live ticket threads, and HTTP 409 optimistic concurrency conflict paths.

---

## 1. Target SLOs (Single Node.js 22 Instance)

| Metric | Target | Notes |
| :--- | :--- | :--- |
| Concurrent Socket.IO connections | ≥ 2,000 sockets | WebSocket transport (`pingInterval: 25s`, `pingTimeout: 20s`) |
| `ticket:join` + `presence:update` p95 | < 40 ms | In-memory room presence map (O(1) join/leave, deduplicated by `userId`) |
| `typing:start` -> `typing:update` p95 | < 25 ms | 6s server-side TTL auto-clear + 3s client debounce |
| `POST /api/complaints/:id/comments` -> `comment:created` fan-out p95 | < 120 ms | MongoDB write + Socket.IO room emit + watcher notification dispatch |
| Optimistic concurrency conflict detection (`PATCH /:id`) | 100% deterministic `409 Conflict` | `expected_version` checked before `$inc: { version: 1 }` |
| Memory overhead per 1,000 idle sockets | ~35–55 MB RSS | Monitor via `GET /api/health/live` (`memoryMb.rss`) and `GET /api/ops/metrics` |

---

## 2. Artillery Socket.IO Load-Test Scenario

Save as `loadtest-socketio.yml` and run with `npx artillery run loadtest-socketio.yml`:

```yaml
config:
  target: "http://127.0.0.1:5000"
  phases:
    - duration: 60
      arrivalRate: 10
      rampTo: 50
      name: "Ramp up to 50 new viewers/sec"
    - duration: 120
      arrivalRate: 50
      name: "Sustained peak campus traffic"
  engines:
    socketio-v3:
      transports: ["websocket"]
      auth:
        token: "{{ $processEnvironment.CMS_LOADTEST_JWT }}"
scenarios:
  - name: "Join ticket room, emit typing, and listen for live updates"
    engine: socketio-v3
    flow:
      - emit:
          channel: "ticket:join"
          data:
            ticketId: "C001"
      - think: 2
      - emit:
          channel: "typing:start"
          data:
            ticketId: "C001"
      - think: 3
      - emit:
          channel: "typing:stop"
          data:
            ticketId: "C001"
      - think: 10
      - emit:
          channel: "ticket:leave"
          data:
            ticketId: "C001"
```

---

## 3. k6 Concurrent Officer Edit Conflict & Comment Burst Test

Save as `loadtest-conflicts.js` and run with `k6 run -e JWT=<officer_token> loadtest-conflicts.js`:

```javascript
import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  vus: 25,
  duration: "30s",
  thresholds: {
    http_req_duration: ["p(95)<250"],
  },
};

export default function () {
  const headers = {
    Authorization: `Bearer ${__ENV.JWT}`,
    "Content-Type": "application/json",
  };

  // Fetch current ticket version
  const getRes = http.get("http://127.0.0.1:5000/api/complaints/track/C001", { headers });
  const version = getRes.json("version") || 1;

  // Attempt optimistic update — under contention, expect either 200 (winner) or 409 (conflict with serverState)
  const patchRes = http.patch(
    "http://127.0.0.1:5000/api/complaints/C001",
    JSON.stringify({ priority: "High", expected_version: version }),
    { headers }
  );

  check(patchRes, {
    "status is 200 or deterministic 409 conflict": (r) => r.status === 200 || r.status === 409,
    "409 includes latest serverState": (r) =>
      r.status !== 409 || Boolean(r.json("serverState.version")),
  });

  sleep(0.5);
}
```

---

## 4. Production Horizontal Scaling Notes

1. **Multi-Replica Socket.IO via Redis Adapter**:
   - The project already includes Redis (`docker-compose.yml` + `ioredis`). When scaling beyond 1 backend replica, install `@socket.io/redis-adapter` and attach `createAdapter(pubClient, subClient)` inside `attachSocketServer()` so `ticket:<id>`, `dept:<dept>`, and `user:<id>` broadcasts propagate across all pods.
   - Move `ticketPresence` from the in-memory `Map` to a Redis Hash (`HSET presence:ticket:<id> <socketId> <json>` with TTL) for cross-replica viewer counts.
2. **Load Balancer / Ingress Sticky Sessions**:
   - Enable sticky sessions (e.g. NGINX `ip_hash` or Kubernetes Ingress `nginx.ingress.kubernetes.io/affinity: cookie`) if allowing HTTP long-polling fallback alongside WebSocket upgrades, or force `transports: ["websocket"]` behind an L7 WebSocket-aware proxy.
3. **Graceful Shutdown & Connection Draining**:
   - `server.ts` closes the Socket.IO server (`closeSocketServer()`), stops BullMQ/schedulers, sends `event: shutdown` to SSE clients, and drains in-flight HTTP requests within `SHUTDOWN_TIMEOUT_MS` (`10000` ms).
4. **Rate Limiting**:
   - Raise `RATE_LIMIT_MAX` appropriately during synthetic load tests (default: `300 req/min` per IP).
