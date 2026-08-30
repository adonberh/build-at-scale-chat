# 05 — Load

The load runner reports the workload separately from the achieved result. A
scenario name is not a claim about real users.

## Scenario definitions

| Scenario | Transport | Connections | Connection creation | Message rate | Duration |
| --- | --- | ---: | ---: | ---: | ---: |
| `smoke` | HTTP | 0 | 0/sec | 1/sec | 15 sec |
| `baseline` | HTTP | 0 | 0/sec | 5/sec | 45 sec |
| `10x` | HTTP | 0 | 0/sec | 50/sec | 45 sec |
| `100x` | HTTP | 0 | 0/sec | 500/sec | 45 sec |
| `spike` | HTTP | 0 | 0/sec | 5 → 3,000 → 5/sec | 45 sec |
| `websocket` | WebSocket + HTTP messages | 100 maximum | approximately 10/sec during ramp-up | approximately 20/sec at full connection count | 50 sec |

The spike holds its 3,000 message attempts/sec peak for 15 seconds. The
WebSocket scenario creates sockets over 10 seconds, holds 100 concurrent
connections for 30 seconds, and ramps down over 10 seconds. Each open socket
creates a message through the HTTP API every five seconds so the service must
broadcast to the connected room subscribers.

## Run a scenario

These commands were verified against the local single-instance reference:

```bash
./scripts/load-test.sh reference smoke
./scripts/load-test.sh reference 100x
./scripts/load-test.sh reference spike
./scripts/load-test.sh reference websocket
```

The runner prints a human-readable summary and creates a timestamped JSON file
under `load-tests/results/`. It uses the pinned `grafana/k6:0.54.0` image when
k6 is not installed locally.

For a team deployment, set `BASE_URL` to that deployment before using the same
`TEAM SCENARIO` command. This external-target form was not run during local
reference verification.

## Verified reference results

The exact JSON artifacts from these runs are retained in `load-tests/results/`.

| Scenario | Messages sent | Achieved messages/sec | p50 | p95 | p99 | Error rate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `smoke` | 16 | 1.07 | 4.97 ms | 9.02 ms | 9.19 ms | 0% |
| `100x` | 22,500 | 500.03 | 1.57 ms | 4.24 ms | 12.57 ms | 0% |
| `spike` | 62,197 | 1,317.31 average | 333.31 ms | 885.92 ms | 10,149.59 ms | 0.14% |
| `websocket` | 774 | 14.88 | 8.05 ms | 20.06 ms | 26.11 ms | 0% |

The WebSocket run recorded 125 successful connection establishments and zero
failed establishments. Its configured maximum concurrency was 100; the total
is higher because some VUs completed and reconnected during ramp-down.

## Observed breakpoint

The reference instance sustained the `100x` profile at 500 writes/sec without
errors. The spike produced visible degradation when offered 3,000 writes/sec:

- k6 reached its 3,000-VU ceiling and warned that it could not schedule all work;
- achieved throughput averaged 1,317.31 messages/sec across the full ramped run;
- p95 rose to 885.92 ms and p99 rose to 10.15 seconds;
- 0.14% of attempted requests failed, including connection resets.

After the tests, all three reference containers remained healthy. The stats
endpoint reported the generated instance ID, zero remaining connections,
process RSS and heap usage, and event-loop p95 lag.

Kafka was not used.
