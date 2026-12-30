# Design

How Keel works, and why it is built this way. Version 1 was a prototype; this describes the rewrite.

## 1. What was wrong with version 1

| Complaint | What we measured (2026-12-30, production) | Cause |
|---|---|---|
| Slow | Chat replies took 5–14 s. Today 2.9 s, sync 3.0 s, first call after a pause 5.4 s | Up to 5 sequential model calls per message. Three round trips to the database per request (one is a deliberately slow password check). SurrealDB Earth sleeps when idle. Every screen waited for the network. |
| Buggy | "give me what's to do today" got an **empty** reply after 10 s | An empty model answer was shown as is |
| Poor answers | 128 of 137 memories were junk from the database load test | The load simulator wrote into the real data, so recall searched mostly noise |
| Childish | Emoji as icons, chat bubbles in stock indigo, `updated 1` as a receipt, dates typed by hand | No design system |

## 2. Goals

- **Instant.** Every screen draws from the phone. The network is never in the way of looking, ticking, editing or searching.
- **Replies in about 2–3 s**, with the first visible progress in about 1 s.
- **Looks like a tool a founder would pay for.** Calm, dense, legible, light and dark.
- **Covers a daily rhythm:** morning brief, evening review, reminders.
- **Several people, kept apart.** Friends and family each have an account. Nobody sees anyone else's notes, on the server or on a shared phone.
- **Stays free.** Within Workers AI's 10,000 neurons/day, SurrealDB Earth Free, and Cloudflare's free Workers, D1, R2 and Durable Objects.

Non-goals: iOS, sharing items between people, email sending.

## 3. Approaches considered

### 3.1 Where the speed comes from
| | Approach | Trade-off |
|---|---|---|
| | Faster model only | Cuts part of the chat time. Screens stay slow and the 5 s cold start stays. |
| | Move to D1 + a Durable Object cache | Fast reads, but gives up SurrealDB, which holds documents, links and vectors in one place, and still needs the network for every screen. |
| **✓** | **Local-first app + single-call assistant** | The phone holds a full copy, so the database's cold start is hidden. The assistant makes one model call instead of up to five. More client code to own. |

### 3.2 How the model changes memory
| | Approach | Trade-off |
|---|---|---|
| | Tool-calling loop (version 1) | One model call per step. Depends on each model's tool support. |
| | JSON mode | Not streamable on Workers AI, and only offered on a few older models. |
| **✓** | **Action lines:** the model writes one JSON object per line, then its reply as plain text | One call. Streams. Works with any text model. A bad line loses one action, not the answer. |

### 3.3 Where accounts live
| | Approach | Trade-off |
|---|---|---|
| | SurrealDB record access | One database for everything, but sign-in would wait for a sleeping database, and Better Auth has no adapter for it. |
| **✓** | **Better Auth on D1**, notes stay in SurrealDB | Sign-in is always fast. Two databases, joined by one column: the person's `space`. |

## 4. The assistant

**One call per message, and no data access.** The phone sends the message together with the context it already has: open items, projects, people, recent turns, and the best local search matches. The server adds matches by meaning if they arrive within 900 ms, calls the model once, and streams back actions and text. **It reads and writes nothing:** the phone turns the actions into changes, with code it shares with the server and the evals (`packages/shared/src/resolve.ts`), and syncs them like any other edit.

```
{"do":"add","kind":"task","title":"Send the deck","project":"Startup A","due":"friday 17:00"}
{"do":"done","ref":3}
That's two things due Friday, so start the deck tomorrow.
```

- **Refs, not ids.** Items are numbered `[1]`, `[2]` in the prompt. The server maps them back.
- **Projects by name.** `B`, `Company B` and `company b` are one project. A new one is created only if none matches.
- **Days in words.** The model repeats the day the way it was said ("next monday", "the 12th 10:00") and `parseWhen` works out the date. Models are poor at calendars; code isn't.
- **It knows where you are.** A message written from an item's or project's page carries that page as FOCUS. "This" and "here" mean it, and new items land in its project.
- **`{"show":…}`** lines draw native blocks in the chat: live lists, choices, tables, timelines, charts. An HTML block is the fallback for anything else. It is rebuilt from a list of allowed tags before it is shown, so it can draw but has no scripts, no links and no way to load or send anything.
- **Undo is local.** Every reply keeps the changes that would take it back.
- **Never empty.** If there's no text, the reply is built from the recorded changes.
- **Never lost.** Messages wait on the phone when it is offline or the server fails, and manual edits never need the assistant. A half-written message is there again after a restart, and a recording that couldn't be written down is kept until it can be.

The same engine has other modes: `brief` (morning), `plan` (proposes a day for each open item, applies nothing), `steps` (breaks a task down), `catchup` (summarises a project).

**Voice.** Speech is written down on the phone where Android can do that, and by Whisper on the server otherwise. Whisper listens for a voice first: without that it writes "You" for a few seconds of silence.

**Photos are read.** The picture goes to the model with the message. It returns a caption and any text it sees, saved on the photo's entry so it can be searched.

**Models.** `@cf/google/gemma-4-26b-a4b-it` for everything, with `@cf/meta/llama-3.3-70b-instruct-fp8-fast` as the fallback before anything has been shown. Measurements and the reasons are in [notes/model-eval.md](notes/model-eval.md).

## 5. The app

### 5.1 Data flow
```
screen ── reads ──▶ in-memory store ◀── loads at start ── SQLite
   └── edits ──▶ store + SQLite + outbox ── one request ──▶ POST /sync ──▶ SurrealDB
```
- Ids are made on the phone, so creating works offline and retries are safe.
- Per field, the edit that reaches the server last wins. That is usually the latest one, but not when a phone was offline for a while. An edit is an operation (`set`, `unset`), not a whole record, so two phones changing different fields don't undo each other.
- Sync runs on open, after edits (debounced) and on pull-to-refresh. It never polls, which protects the database's active-hours allowance.
- **One SQLite file per account.** Signing out closes and deletes it. If Android won't let go of the file yet, a marker beside it says whose it was, and it is deleted at the next start. Without a marker nothing is ever deleted: a phone that has lost its session looks the same as one nobody signed in on.

### 5.2 Screens
| Screen | Purpose |
|---|---|
| **Welcome, sign-in, join, reset** | An account, an invite code, and a way back in |
| **Today** | The day line, what's next, overdue, today, done. The brief and the review appear here as cards when it's time |
| **Plan** | Week load at a glance, agenda by day, month grid |
| **Projects** | Every venture with its next step, open count and attention. One page each, with decisions, ideas, people and files |
| **Library** | Instant search over everything, by kind |
| **Assistant** | The conversation. Opens from the dock on any screen and knows which project or item you came from |
| **Item** | Edit in place, saves itself |
| **Review** | Evening shutdown: a suggested day for everything still open, all adjustable, applied at once |
| **Focus** | One task, one timer |
| **Insights** | What got done, and which venture it went to |
| **Settings, account, people, what Keel knows** | Daily rhythm, theme, app lock, sign-in details, devices, export, invites for the owner, and the assistant's standing notes about you |

### 5.3 The dock
The message bar sits above the tabs on every main screen. Capture is always one tap away, and it carries the context of the screen it was opened from.

### 5.4 Visual language
- **Ink and paper.** The interface is neutral. **Colour only ever means a venture** (eight hues, checked for colour blindness and contrast in both themes) or urgency.
- **Signature: the day line.** One thin line from morning to evening with a mark per timed item in its venture's colour and a marker for now. The same stacked-line idea shows week load and attention.
- **Type:** Geist, with tabular figures for times.
- **Icons:** Lucide, one stroke weight. No emoji.
- **Motion:** 180–280 ms, only to explain a change. Respects reduced motion.

### 5.5 Reminders
- Scheduled on the phone from the local copy, so they fire offline and need no push server. After every start everything is scheduled again, because Android drops an app's alarms when it is force-stopped.
- Channels: brief and review, reminders, urgent alarms (own bell, also when the phone is silent), quick capture. Answers in the notification: Done, In an hour, Tomorrow. They work while the app is closed.
- A repeating item rings on each of its coming days. "In an hour" moves only that turn, not the item's own hour, and an answer to a turn that has been dealt with already does nothing.
- "Quick capture" keeps a quiet notification that takes text without opening the app (optional).

### 5.6 Capture from elsewhere
Text, links and photos can be shared into Keel from any app. They land in the message box, so nothing is sent before the person has seen it. A home-screen widget shows what's next. It is handed the coming days in advance and redrawn every hour, so it stays right without the app running.

### 5.7 App lock
Optional. Fingerprint, face or the phone's PIN, asked for on opening and after a minute away. Turning it off needs the same proof.

## 6. The server
- **`POST /sync`** is the only way data is written. It takes changes and returns what changed since a cursor.
- **`POST /chat`** streams server-sent events. `/search` finds by meaning, `/upload` and `/files/*` handle photos, `/transcribe` handles long voice notes.
- **`POST /admin/migrate`** lets the Worker apply its own schema, so nobody types the database password. It is the only thing the maintenance token (`AUTH_TOKEN`) opens once the owner has an account.
- **The SurrealDB client is raw JSON-RPC over HTTP** with a cached sign-in token. The SDK cost more CPU than the free plan allows.
- **Version 1's routes** answer the old app until the owner has moved to an account, and are closed after that.

### 6.1 Accounts
- **Better Auth** on D1: email and password now, Google as soon as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set. The app asks `/health` whether to show the Google button, so that needs no new APK.
- **Password hashing runs in a Durable Object.** scrypt takes 70–90 ms of CPU. The free plan gives a Worker 10 ms per request and a Durable Object 30 s.
- **Joining takes an invite code** made by the owner. Everyone shares one free AI allowance, so the owner decides who is in.
- **Everyone has their own `space`** in SurrealDB. Every query is bound to the space of the session, never to anything in the request. Photo addresses carry the space and are checked against it.
- **Limits:** 60 messages (`DAILY_MESSAGES`) and 100 photos per person and day, none for the owner. Voice notes count by the minute.
- **The owner's code** gives the first account the notes of version 1. `pnpm --filter worker owner-code` makes it, with the Cloudflare login that can also deploy the server. No web address hands one out, because whoever could ask for it would own everything. From then on the old static token opens nothing but maintenance. Run again later, the same command makes a code for the owner to choose a new password.
- **Forgotten passwords** are reset with a code the owner makes, good for 24 hours, because there is no mail service yet.
- **The owner sees** names, last activity and message counts. Never notes.

## 7. Risks
- **Small models file things wrongly.** Mitigation: 46 eval cases, deterministic matching for projects and dates, receipts with undo.
- **The whole memory is kept in the phone's memory** (thousands of entries). Revisit at about 20,000.
- **Everyone shares 10,000 neurons a day.** A message costs about 18, so that is some 550 messages. Watch it as people join.
- **Android may delay notifications** for battery reasons. The app uses exact alarms (`USE_EXACT_ALARM`). Google Play allows that only for alarm and calendar apps, so a store release may have to ask for `SCHEDULE_EXACT_ALARM` instead.
- **SurrealDB Earth Free** has an active-hours limit that several people could reach sooner. Reading it needs the SurrealDB Studio sign-in.

## 8. Not built
- Email: verification and self-service password reset. Needs a mail service.
- Several devices editing the same text at once. The last edit of a field wins.
- iOS.
