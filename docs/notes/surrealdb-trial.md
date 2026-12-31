# Is SurrealDB's free plan enough?

SurrealDB holds documents, links and vectors in one place, which suits notes that point at each other. Its free plan has two catches: the database sleeps when it isn't used, and its active hours are limited (100 a month in December 2026). This was a trial to decide between it and Cloudflare's D1 with Vectorize.

## What was tried
A small Worker replayed a realistic day against an early prototype, whose screens still asked the server for everything: 12 visits to the app, 20 messages, a morning brief and an evening review. The plan was to let it run for a week, with 15 active hours a week as the most it should use.

## Latency
Measured on 2026-12-30 from Dhaka, with the server as it is now.

| What | Time |
|---|---|
| A sync while the database is awake | 0.3 to 0.5 s |
| The first sync after it fell asleep | 4 to 7 s |
| Everything there is (137 entries, 24 messages), on a new phone | one call, 4 to 7 s with the wake-up in it |

## Verdict
**SurrealDB stays**, for a different reason than the one the trial was looking for.

- The app became local-first: it keeps a full copy on the phone. Opening the app, searching, planning and ticking things off don't touch the database, so its wake-up time is never something to wait for. It is only reached to sync, and to look something up by meaning during a chat, which gives up after 0.9 s.
- The phone syncs when something changed or the app is opened, instead of the database being asked for every screen. That makes active hours a much smaller question.
- **Not measured:** the active-hours figure itself.
- **What the trial did wrong:** the simulator wrote into real data, and its entries crowded out the real ones in search. A next one gets a database of its own.

If the hours do run out one day, only `worker/src/db/store.ts` knows which database it is, and its tests describe what a replacement has to do.
