# Personal Assistant

A second memory you talk to: capture tasks, ideas and decisions by chat or voice; an AI files them, reminds you, and reviews your day.

- Design: [docs/superpowers/specs/2026-12-08-personal-assistant-design.md](docs/superpowers/specs/2026-12-08-personal-assistant-design.md)
- New machine setup: [docs/setup-new-machine.md](docs/setup-new-machine.md)
- Stack: Expo (Android) · Cloudflare Workers · SurrealDB Earth · Workers AI · R2

## Layout
- `packages/shared` — shared zod schemas and types
- `worker` — Cloudflare Worker API (Hono)
- `tools/gate-sim` — SurrealDB Earth active-hours simulator

## Dev
```
pnpm install
pnpm test
```

### Repository tests (need a local SurrealDB 4)
```
docker run -d --name pa-surreal -p 8000:8000 surrealdb/surrealdb:v4 start --user root --pass root memory
pnpm --filter worker test:repo
```
