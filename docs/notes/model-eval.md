# Which model runs the assistant

**Decision (2026-12-30):** `@cf/google/gemma-4-26b-a4b-it` for everything, photos included. Fallback: `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, tried only while nothing of an answer has been shown yet.

A reply takes about 1.2 s and 18 neurons. For comparison: an early prototype with `gpt-oss-120b` in a tool-calling loop took 5–11 s and about 192 neurons, so the free 10,000 neurons a day now go about 11 times further.

## How it was measured
- `evals/`: made-up conversations in a made-up world (companies such as Northwind, Lumen and Shop D). A case sends one message with the context the app would send, applies the model's actions with the app's own code, and checks the result: is the item there, with the right kind, project and day, and is nothing else touched?
- Score: share of checks passed, averaged over the cases. "Perfect": cases with every check passed.
- Through a local `wrangler dev` with the real Workers AI, prompts of about 1,600 tokens, temperature 0. Seconds are the median, with the 90th percentile in brackets. They include the trip from Dhaka to Cloudflare.
- Neurons are worked out from the token counts Workers AI reports and its price list of 30 December 2026.

## First round: same first prompt for all
The full set for the cheap models, five quick cases for the expensive ones, to stay inside the free allowance.

| Model | Cases | Score | Perfect | First word | Whole answer | Neurons per message | Errors |
|---|---|---|---|---|---|---|---|
| **gemma-4-26b-a4b-it** | 32 | 0.876 | 23 | 1.5 (2.2) | 2.2 (3.1) | 15.8 | 1 timeout |
| glm-4.7-flash | 32 | 0.722 | 11 | 0.8 (1.2) | 1.4 (5.7) | 11.8 | none |
| phonellm-mini-alpha-2 | 32 | 0.451 | 6 | 0.7 (1.2) | 0.9 (1.4) | 9.3 | 3, no capacity |
| llama-3.3-70b-instruct-fp8-fast | 5 | 1.000 | 5 | 1.3 (1.7) | 2.0 (3.6) | 58.2 | none |
| gpt-oss-120b | 5 | 0.950 | 4 | 3.0 (3.8) | 3.2 (5.0) | 63.0 | none |
| mistral-small-3.1-24b | 5 | 0.900 | 4 | 1.0 (1.3) | 1.6 (5.8) | 59.0 | none |
| qwen3.8-27b | 5 | 0.871 | 3 | 1.0 (2.4) | 2.6 (5.5) | 102.8 | none |
| llama-4-scout | 5 | 0.771 | 2 | 3.5 (5.3) | 10.6 (17.5) | 44.4 | none |
| gpt-oss-20b | 5 | 0.550 | 2 | 1.6 (6.0) | 1.6 (6.0) | 23.3 | 2 empty answers |

- **glm-4.7-flash** was the fastest usable one, but it changed things nobody asked for: it marked items as done on a plain "thanks". For something that keeps your commitments, that rules it out.
- **llama-3.3-70b** was perfect on its five cases and costs almost four times as much, so it is the fallback.

## Second round: improving the prompt on Gemma
| Prompt | Cases | Score | Perfect | First word | Whole answer | Neurons per message | Errors |
|---|---|---|---|---|---|---|---|
| first | 32 | 0.876 | 23 | 1.5 (2.2) | 2.2 (3.1) | 15.8 | 1 timeout |
| second | 32 | 0.904 | 26 | 1.0 (1.5) | 1.6 (2.8) | 15.1 | 1 timeout |
| third: days in words, not dates | 32 | 0.969 | 30 | 1.0 (1.6) | 1.9 (3.4) | 15.8 | none |
| fourth: offers only what it can do | 33 | 0.973 | 31 | 1.1 (1.8) | 1.7 (3.4) | 16.1 | none |
| fifth: more examples, ten more cases | 43 | 0.981 | 41 | 0.8 (1.3) | 1.2 (2.1) | 17.6 | none |

The biggest step was letting the model repeat a day the way it was said ("next monday") and working out the date in code.

The ten cases added for the fifth prompt came from trying the app: messages written from an item's or project's page ("move this to Friday"), repeating items, clashing appointments, and small talk that must change nothing.

The two misses of the fifth run were an example that had got lost and a check that was too strict. Both were fixed and run again two or three times, with 17 of 18 answers perfect. The full set wasn't run again after that.

### The evening review
Trying the app showed more faults: with a full day ahead, the review still put things on it, its closing sentence proposed moves that its own suggestions didn't make, and it wanted to drop something only a week late. A case for that failed 3 times out of 3. With clearer rules, and with the number of days something is late written out instead of left to the model, both review cases passed 3 times out of 3.

### Knowing itself (2026-12-31)
Using the app for a day showed a different kind of fault: Keel denied things it can do, such as the morning brief, and its replies claimed changes that hadn't happened. Nine cases were added for that.

| Prompt | Cases | Score | Perfect | First answer | Whole answer | Neurons per message |
|---|---|---|---|---|---|---|
| what Keel can do, in every prompt | 55 | 0.958 | 48 | 1.0 (2.4) | 1.6 (3.6) | 24.2 |
| only in messages about Keel | 55 | 0.980 | 51 | 0.8 (1.7) | 1.2 (3.4) | 20.9 |
| with fixes in code | 55 | 0.986 | 53 | 1.0 (2.7) | 1.3 (4.3) | 21.0 |

- A longer prompt made unrelated cases worse. What only some messages need is now left out of the others.
- Being told not to claim anything didn't stop the model from doing so. The server now leaves such sentences out, because the card under the reply shows what really happened.
- One of the two misses was fixed in code afterwards. In the other, asking what to do first on a project's page brings up other projects.

### What isn't built in (2026-12-31)
Nine more cases, for fields, roles, own types, trackers and mini-apps. The day's allowance was used up before the whole set could run again, so these are samples: 9 of 11 at the first try, 20 of 23 with older cases mixed in, and 7 of 7 of the ones that had failed after the prompt was split into parts. **The full set of 64 hasn't been run on the final prompt.**

**Mini-apps.** Models on the free plan wrote small tools from one sentence, and each was used in a browser with the clock moved and the page closed and opened again.

| Round | Result |
|---|---|
| Plain instructions | None passed everything. Most forgot when something had started |
| Helpers for time and memory (`keel.open`, `keel.left`) | 3 of 8 |
| Helpers for text and buttons as well | 8 of 8 usable, two of them after a tap on Start |
| Three tools the prompt was never tuned for | Gemma 4: 3 of 3. GPT-OSS 120B: 1 of 3 |

So Gemma writes them (24 to 42 neurons, about ten seconds) and GPT-OSS repairs. Seven simple tools with one run each are a rough impression, no more.

## What these numbers don't say
- Only Gemma ran on the improved prompts. The others might gain as much.
- Five cases are a rough impression, not a ranking. The expensive models were only tried on those.
- Mostly one run per case. Single cases can go the other way on another day.
- The cases were written by the same author as the prompt, in English, about made-up companies.
- **Still wrong now and then:** a long rambling voice note, where one meeting out of several things isn't filed as its own event.

## Running it again
See the [evals' readme](../../evals/README.md). The full set of 64 cases on Gemma costs about 1,500 neurons.

## The tool-calling loop, for comparison (2026-12-08)
Eight cases through the prototype's loop: gpt-oss-120b 0.94 at 192 neurons per message, glm-4.7-flash 0.81 at 61, granite-4.0-h-micro 0.00. Details are in the git history of this file.
