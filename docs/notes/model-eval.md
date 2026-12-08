# Assistant model eval — 2026-12-08

**Method.**
- Ran `evals/`: 8 fictional fixtures (companies A–E) sent through `/chat` on a local Worker, with the real Workers AI binding and a local SurrealDB 4.
- Scoring: share of expected memories found, with the right kind, project and date. Penalties: −0.25 per duplicate project, and −0.05 per extra entry beyond 2.
- The system prompt includes a 14-day calendar, added after a first run where glm-4.7-flash got "Friday" wrong.

| Fixture | glm-4.7-flash | gpt-oss-120b | granite-4.0-h-micro |
|---|---|---|---|
| 01 single deadline ("by Friday 5pm") | 1.00 | 1.00 | 0.00 |
| 02 brain dump for B | 0.50 | 0.50 | 0.00 |
| 03 decision + task for C | 0.50 | 1.00 | 0.00 |
| 04 idea | 1.00 | 1.00 | 0.00 |
| 05 "Company B" / "B" / "B startup" | 0.50 | 1.00 | 0.00 |
| 06 "tomorrow" at 23:30 Dhaka | 1.00 | 1.00 | 0.00 |
| 07 complete by description | 1.00 | 1.00 | 0.00 |
| 08 person note | 1.00 | 1.00 | 0.00 |
| **Mean** | **0.81** | **0.94** | **0.00** |

**Measured cost** (Cloudflare analytics, same day):

| Model | ~neurons / message | ~neurons for 20 messages/day |
|---|---|---|
| gpt-oss-120b | 192 | 3,800 |
| glm-4.7-flash | 61 | 1,200 |
| granite-4.0-h-micro | 5 | 100 (never produced usable tool calls) |

Embeddings (bge-base-en-v1.5) cost under 0.1 neuron each.

**Pick: `@cf/openai/gpt-oss-120b`.** It has the highest score, and its daily estimate stays under the 6,000-neuron budget, which leaves room for the brief, review and embeddings within the free 10,000/day. **Fallback:** `@cf/zai-org/glm-4.7-flash`. Switch to it if real usage regularly exceeds the allowance.

**Known gap (fixture 02):** both models merged "I own the backend and the payment flow" into one decision instead of two tasks. We'll revisit with real usage before tuning the prompt further, to avoid overfitting to the fixtures.
