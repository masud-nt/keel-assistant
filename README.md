# Keel Assistant

**A second memory you talk to.** Say what's on your plate the way you'd tell a colleague, by text, voice or photo. Keel files it under the right project, puts it on the right day, reminds you, and helps you plan the morning and close the evening.

An Android app and its server, built to run entirely on free plans.

![Five screens of Keel: the day with its morning brief, a conversation that files three things at once, a task broken into steps, what got finished, and the day in dark mode](docs/images/keel.png)

## The problem
If you run several things at once, the work of keeping a task board up to date never ends, so the board is always out of date. Chat assistants listen well, but they forget, and they can't ring your phone.

Keel sits in between. You talk, it does the filing, and you can always see, edit and undo what it filed.

> "Call Karim tomorrow at 3, the checkout bug is urgent, and an idea: weekly stock report"

becomes a call with a time, an urgent task and an idea, each in its project.

## What it does
- **Captures** text, voice, photos and anything shared from another app
- **Organises** tasks, events, ideas, decisions, notes and people by project
- **Keeps a daily rhythm:** a morning brief, and an evening review that finds a new day for what's left
- **Reminds** from the phone itself, with a real alarm for what's urgent, also offline
- **Helps on request:** breaks a task into steps, catches you up on a project, answers from your notes with lists, tables and charts
- **Works by hand and offline.** Only the assistant needs a connection
- **Keeps people apart:** accounts by invitation, each with notes nobody else can see

## How it works
```mermaid
flowchart LR
  subgraph Phone["Android app"]
    UI[Screens] <--> Store[(SQLite copy + outbox)]
    Resolver[Actions become changes] --> Store
  end
  subgraph Worker["Cloudflare Worker"]
    Chat["/chat"]
    Sync["/sync"]
  end
  UI -- "message + context" --> Chat
  Chat --> AI[Workers AI]
  Chat -- "actions + reply, streamed" --> Resolver
  Store <-- "changes" --> Sync
  Sync <--> DB[(SurrealDB: notes)]
  Worker --- D1[(D1: accounts)]
  Worker --- R2[(R2: photos)]
```

The decisions that shaped it:

| Decision | Why |
|---|---|
| **The phone holds a full copy** | Screens never wait for the network, and the free database may sleep without anyone noticing |
| **One model call per message, no agent loop** | The first version called the model in a loop and took 5–11 s. One streamed call takes about 1.2 s and a tenth of the cost |
| **The model writes lines, code does the rest** | It writes one JSON action per line, then its reply. Dates, project matching, duplicates and undo are plain, tested code |
| **Days stay in words** | The model repeats "next monday" and code works out the date. That was the biggest gain in accuracy |
| **Chosen by measurement** | Nine models compared on realistic messages, scored on what ends up saved |

More in the [design](docs/design.md) and the [model comparison](docs/notes/model-eval.md), which also says what its numbers don't show.

## Built with
| | |
|---|---|
| App | Expo SDK 58, React Native, TypeScript, SQLite |
| Server | Cloudflare Workers, Hono, Zod, Better Auth |
| Data | SurrealDB (notes and vectors), D1 (accounts), R2 (photos) |
| AI | Gemma 4 26B with Llama 3.3 70B as the fallback, Whisper for voice, EmbeddingGemma for search by meaning |

## Run it
**Your own server, on free plans:** follow the [self-hosting guide](docs/self-hosting.md). It goes from an empty Cloudflare account to the app on your phone.

**On your computer**, with Node 22+, pnpm 10 and Docker. The models run at Cloudflare, so this needs a free account there too:
```bash
pnpm install
pnpm --filter worker db:local                      # SurrealDB in Docker, on port 8010
cp worker/.dev.vars.example worker/.dev.vars
pnpm cf login
pnpm cf d1 migrations apply ACCOUNTS --local
pnpm --filter worker dev                           # http://localhost:8787
```
The local accounts belong to the database id in `.env`, so run the `--local` command again if you change it.

Then, in a second terminal, create the tables and some made-up data:
```bash
curl -X POST -H "Authorization: Bearer devtoken" http://127.0.0.1:8787/admin/migrate
pnpm --filter evals exec tsx seed.ts
```
To start the app, see [mobile/README.md](mobile/README.md).

## Tests
```bash
pnpm test                          # shared code, server, evals
pnpm --filter worker test:engine
pnpm --filter worker test:db       # needs the SurrealDB from above
cd mobile && npm test
```
Separate [evals](evals/README.md) check how well a real model files what people say.

## Where things are
| Folder | What |
|---|---|
| [`mobile/`](mobile/README.md) | The Android app |
| `worker/` | The server |
| `packages/shared/` | What both must agree on: actions, dates, search, sync |
| [`evals/`](evals/README.md) | Checks on how well a model files things |
| `docs/` | Design, model comparison, self-hosting |

## State of the project
In a small beta. Not there yet: iOS, reset emails (the owner hands out reset codes instead), and a store release.

[Contributions](CONTRIBUTING.md) are welcome.

## License
[MIT](LICENSE)
