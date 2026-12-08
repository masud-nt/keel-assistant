# Assistant evals

Fictional conversations (companies A–E) that check how well a Workers AI model files memories through `/chat`.

1. Start local SurrealDB (`docker start pa-surreal`) and apply the schema (`pnpm --filter worker db:apply` with root env vars).
2. `worker/.dev.vars` must include `ALLOW_DEV_OVERRIDES=1` and `AUTH_TOKEN=devtoken`. Then run `..\wr.ps1 worker dev`. The AI binding is remote, and uses the project's Cloudflare login and free allowance.
3. Run the eval:
   `pnpm --filter evals start -- --models @cf/zai-org/glm-4.7-flash,@cf/openai/gpt-oss-120b`

Score per fixture = matched expectations − 0.25 × duplicate projects − 0.05 × (extra entries − 2), clamped to 0..1.
