# Keel

A second memory you talk to. Say what's on your plate the way you'd tell a colleague, by text, voice or photo. Keel files it under the right venture, puts it on the right day, reminds you, and helps you plan the morning and close the evening.

Built for people who run several things at once and don't want another board to maintain.

![Five screens of Keel: the day with its morning brief, a conversation that files three things at once, a task broken into steps, what got finished, and the day in dark mode](docs/images/keel.png)

- **Local-first.** Every screen draws from the phone. Works offline, syncs when it can.
- **One sentence, several items.** "Call Karim tomorrow at 3, the checkout bug is urgent, and an idea: weekly stock report" becomes an event, an urgent task and an idea, with an undo.
- **A daily rhythm.** Morning brief, evening review that finds a new day for what's left, reminders, and a real alarm for what's urgent.
- **Accounts by invitation.** Everyone's notes are kept apart.
- **Runs on free tiers.**

| | |
|---|---|
| App | Expo SDK 58, React Native, SQLite, Android |
| Server | Cloudflare Workers, Hono, Better Auth on D1, R2 for photos |
| Memory | SurrealDB |
| Assistant | Gemma 4 on Workers AI, one streamed call per message |

## Layout
- `mobile/`: the Android app ([readme](mobile/README.md))
- `worker/`: the server
- `packages/shared/`: what both must agree on: actions, dates, sync
- `evals/`: checks how well a model files things ([readme](evals/README.md))
- `docs/`: [design](docs/design.md), [model comparison](docs/notes/model-eval.md), [setting up a new computer](docs/setup-new-machine.md)

## Try it locally
```powershell
pnpm install
pnpm --filter worker db:local     # SurrealDB in Docker, on port 8010
Copy-Item worker\.dev.vars.example worker\.dev.vars
.\wr.ps1 worker d1 migrations apply keel-accounts --local
.\wr.ps1 worker dev --port 8787
```
Then, in a second window, put the tables and some made-up data in:
```powershell
curl.exe -X POST -H "Authorization: Bearer devtoken" http://127.0.0.1:8787/admin/migrate
npx tsx evals\seed.ts
```
The app is started from `mobile/`, see its readme.

## Tests
```powershell
pnpm test                       # shared code, server, evals
pnpm --filter worker test:engine
pnpm --filter worker test:db    # needs the local SurrealDB
cd mobile; npm test
```
