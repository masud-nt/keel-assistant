# Personal Assistant

A second memory you talk to: capture tasks, ideas and decisions by chat or voice; an AI files them, reminds you, and reviews your day.

- Design: [docs/superpowers/specs/2026-12-08-personal-assistant-design.md](docs/superpowers/specs/2026-12-08-personal-assistant-design.md)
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
