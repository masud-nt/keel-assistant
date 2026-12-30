# SurrealDB Earth active-hours gate

> **Closed on 2026-12-30: SurrealDB stays.** The simulator is stopped and its code is removed; this note describes how the trial was set up. The verdict is at the end.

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
- **Cloudflare:** personal account only. Wrangler runs through `.\wr.ps1 <dir> …`, which uses a project-local login in `.wrangler-home/` and never touches the global one.
- **`pa-worker`:** deployed. Secrets `SURREAL_URL` and `SURREAL_USER` (`pa_worker`) are set.
- **`pa-gate-sim`:** deployed with `--var GATE_TZ:Asia/Dhaka`. **Repeat that flag on every redeploy.** `TARGET_URL` is set.

### Owner-only steps (secrets)
1. **Create the DB user.** In SurrealDB Studio → personal-assistant → main/main → query tab, run:
   `DEFINE USER pa_worker ON DATABASE PASSWORD "<a long password>" ROLES EDITOR;`
2. **Store it as a Worker secret:** `.\wr.ps1 worker secret put SURREAL_PASS`
3. **Create the API token.** This saves it to `.secrets/auth-token.txt` (gitignored) and sets it on both Workers:
   `$t=[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)); New-Item -ItemType Directory -Force .secrets | Out-Null; Set-Content .secrets\auth-token.txt $t -NoNewline; $t | .\wr.ps1 worker secret put AUTH_TOKEN; $t | .\wr.ps1 tools/gate-sim secret put TARGET_TOKEN`
4. **Apply the schema:**
   `$env:SURREAL_URL="https://<instance>.surrealdb.earth"; $env:SURREAL_NS="main"; $env:SURREAL_DB="main"; $env:SURREAL_USER="pa_worker"; $env:SURREAL_PASS=Read-Host "DB password"; pnpm --filter worker db:apply`

### Run and stop
- **Logs:** `.\wr.ps1 tools/gate-sim tail`. Every call should return 2xx.
- **Readings:** record the Earth active-hours figure (Studio → instance overview → Usage) once a day.
- **After 7 days:** write the verdict, then stop the simulator with `.\wr.ps1 tools/gate-sim delete`.

## Readings
| Day | Date | Active hours (cumulative) | Δ hours | Notes |
|---|---|---|---|---|
| 0 | 2026-12-08 15:10 (Dhaka) | 0 (nothing metered yet) | – | start. Smoke test passed on Earth: create → recall (score 0.87) → patch → delete. First simulated session 16:12. |
| 0 | 2026-12-08 16:15 (Dhaka) | – | – | First simulated session (16:12, due at the 16:15 tick) ran against Earth: 2 entries created and marked done. |

## Latency
Measured on 2026-12-30 with version 2's server, from Dhaka. Version 1's simulator never got a full reading.

| What | Time |
|---|---|
| A sync while the database is awake | 0.3 to 0.5 s |
| The first sync after it fell asleep | 4 to 7 s |
| Everything there is (137 entries, 24 messages), on a new phone | one call, 4 to 7 s with the wake-up in it |

## Verdict
**SurrealDB stays**, for a different reason than the one this trial was looking for.

- Version 2 keeps a full copy on the phone. Opening the app, searching, planning and ticking things off don't touch the database at all, so its wake-up time is never something to wait for. It is only reached to sync, and to look something up by meaning during a chat, which gives up after 0.9 s.
- That also makes the active hours a much smaller question. The phone syncs when something changed or the app is opened, instead of the database being asked for every screen.
- **Not read:** the active-hours figure itself. It is in SurrealDB Studio (instance overview, Usage), behind the owner's sign-in. Worth a look after a week with several people on it: the free plan is what limits the beta, together with the daily AI allowance.
- **What the trial did wrong:** the simulator wrote into the owner's real memory. 128 of the 137 entries there were its own. They were marked as deleted on 2026-12-30, after a backup. A next one gets its own database.

If the hours do run out one day, the way out is smaller than it was: only `worker/src/db/store.ts` knows which database it is, and its tests describe what a replacement has to do.
