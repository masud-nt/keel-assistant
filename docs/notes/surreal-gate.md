# SurrealDB Earth active-hours gate

Decides whether SurrealDB Earth (Free) stays as the database (design spec §4.4b).
**Pass:** a typical week uses **≤ 15 active hours**, and p95 latency (including the first call after idle) is acceptable for chat.
**Fail:** Plan 2 starts with a D1 + Vectorize implementation of `MemoryRepository`.

## What the simulator does
`tools/gate-sim` is a cron Worker (every 5 minutes) that replays a realistic day against the deployed API, in `GATE_TZ` local time:
- 12 app sessions between 08:00 and 23:00 (≥ 20 min apart, randomized per day). Each starts with `GET /sync`.
- 20 chat-equivalents/day (each = `POST /recall` + `POST /entries` + `PATCH /entries/:id`).
- Morning brief 08:00 and evening review 21:00 (`GET /sync` + `POST /recall`).

Workers AI cost: ~44 embeddings/day, far inside the free allowance.

Note: the Worker opens a new SurrealDB HTTP connection (with sign-in) per request, so measured latency includes that round-trip. Active hours are what decide the gate; latency is secondary.

## Procedure
1. **(You)** Create a SurrealDB Earth **Free** instance. Note its URL and create a database user (namespace `pa`, database `main`).
2. Apply the schema:
   `SURREAL_URL=… SURREAL_NS=pa SURREAL_DB=main SURREAL_USER=… SURREAL_PASS=… pnpm --filter worker db:apply`
3. Deploy the API:
   - `cd worker`
   - `npx wrangler secret put AUTH_TOKEN` (a long random string), then `SURREAL_URL`, `SURREAL_USER`, `SURREAL_PASS`
   - `npx wrangler deploy`
   - Check: `curl https://pa-worker.<you>.workers.dev/health` → `{"ok":true}`
4. Deploy the simulator:
   - `cd tools/gate-sim`
   - Set `GATE_TZ` in `wrangler.jsonc` to your timezone
   - `npx wrangler secret put TARGET_URL`, then `TARGET_TOKEN`
   - `npx wrangler deploy`
5. Check the logs (`npx wrangler tail pa-gate-sim`) at the next scheduled time. Every call should return 2xx.
6. Record the Earth **active hours** reading below once a day, at about the same time.
7. After 7 days:
   - Compute the weekly total and the latency stats from the logs. Use `first_of_tick: true` lines for the cold-start latency.
   - Write the verdict.
   - Stop the simulator: `npx wrangler delete --name pa-gate-sim`.

## Readings
| Day | Date | Active hours (cumulative) | Δ hours | Notes |
|---|---|---|---|---|
| 0 | | | – | start |

## Latency
| Metric | Value |
|---|---|
| p50 all calls | |
| p95 all calls | |
| p95 first call after idle | |

## Verdict
_pending_
