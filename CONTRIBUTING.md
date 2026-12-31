# Contributing

Bug reports, ideas and pull requests are welcome. For anything bigger than a fix, open an issue first, so we can agree on the direction before you spend time on it.

1. Set it up as described under "Run it" in the [readme](README.md).
2. Write a test that fails without your change.
3. Run the tests of the part you changed, and its type check: `npx tsc --noEmit` in `worker/` or `packages/shared/`, `npm run typecheck` and `npm run lint` in `mobile/`.
4. If you changed the prompt or the model, run the [evals](evals/README.md) and put the scores from before and after in the pull request.

Keep in mind:
- Nothing may need a paid plan. A Worker has 10 ms of CPU per request on the free one.
- Every screen reads from the phone's own copy, never straight from the network.
- Use made-up people and companies in tests and examples.

**Security problems:** please don't open a public issue. Use "Report a vulnerability" in the repository's Security tab.
