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

## Setup (done 2026-12-08)
- **SurrealDB Earth Free instance:** `personal-assistant` (namespace `main`, database `main`).
- **Cloudflare:** personal account only. Wrangler runs through `.wr.ps1 <dir> …`, which uses a project-local login in `.wrangler-home/` and never touches the global one.
- **`pa-worker`:** deployed. Secrets `SURREAL_URL` and `SURREAL_USER` (`pa_worker`) are set.
- **`pa-gate-sim`:** deployed with `--var GATE_TZ:Asia/Dhaka`. **Repeat that flag on every redeploy.** `TARGET_URL` is set.

### Owner-only steps (secrets)
1. **Create the DB user.** In SurrealDB Studio → personal-assistant → main/main → query tab, run:
   `DEFINE USER pa_worker ON DATABASE PASSWORD "<a long password>" ROLES EDITOR;`
2. **Store it as a Worker secret:** `.wr.ps1 worker secret put SURREAL_PASS`
3. **Create the API token.** This saves it to `.secrets/auth-token.txt` (gitignored) and sets it on both Workers:
   `$t=[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)); New-Item -ItemType Directory -Force .secrets | Out-Null; Set-Content .secretsauth-token.txt $t -NoNewline; $t | .wr.ps1 worker secret put AUTH_TOKEN; $t | .wr.ps1 tools/gate-sim secret put TARGET_TOKEN`
4. **Apply the schema:**
   `$env:SURREAL_URL="https://<instance>.surrealdb.earth"; $env:SURREAL_NS="main"; $env:SURREAL_DB="main"; $env:SURREAL_USER="pa_worker"; $env:SURREAL_PASS=Read-Host "DB password"; pnpm --filter worker db:apply`

### Run and stop
- **Logs:** `.wr.ps1 tools/gate-sim tail`. Every call should return 2xx.
- **Readings:** record the Earth active-hours figure (Studio → instance overview → Usage) once a day.
- **After 7 days:** write the verdict, then stop the simulator with `.wr.ps1 tools/gate-sim delete`.

## Readings
| Day | Date | Active hours (cumulative) | Δ hours | Notes |
|---|---|---|---|---|
| 0 | 2026-12-08 15:10 (Dhaka) | 0 (nothing metered yet) | – | start. Smoke test passed on Earth: create → recall (score 0.87) → patch → delete. First simulated session 16:12. |
| 0 | 2026-12-08 16:15 (Dhaka) | – | – | First simulated session (16:12, due at the 16:15 tick) ran against Earth: 2 entries created and marked done. |

## Latency
| Metric | Value |
|---|---|
| p50 all calls | |
| p95 all calls | |
| p95 first call after idle | |

## Verdict
_pending_
