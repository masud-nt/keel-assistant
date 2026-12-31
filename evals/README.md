# Evals

Checks how well a Workers AI model files what someone tells it, using the app's own code for everything around the model. The people and companies are made up.

- `world.ts`: the made-up memory a conversation starts from, and what the checks can look at.
- `cases.ts`: the conversations. Each has a `golden` answer, which has to score full marks, so a check that can't be passed shows up at once.
- `run.ts`: sends the cases to a model through the local server and prints score, speed and cost.
- `seed.ts`: fills a **local** server with the same world, to try the app with something in it.

## Checks without a model
```powershell
pnpm --filter evals test
```

## With a model
This uses your free Workers AI allowance: about 18 neurons per case on Gemma, up to 100 on the largest models. The run prints what it used.

1. `worker\.dev.vars` needs `ALLOW_DEV_OVERRIDES=1` and `AUTH_TOKEN=devtoken` (see `worker\.dev.vars.example`).
2. Start the server: `pnpm --filter worker dev`. The models run at Cloudflare, everything else on this computer.
3. In `evals\`:
   ```powershell
   npx tsx run.ts --models @cf/google/gemma-4-26b-a4b-it --parallel 4 --tag my-change --show
   ```
   - `--cases "deadline,brain dump"` runs only those, `--cases quick` five varied ones for expensive models.
   - `--show` prints what the model wrote in every case that wasn't perfect.
   - Results are kept in `results/`, which isn't in git.

What came out so far: [the model comparison](../docs/notes/model-eval.md).
