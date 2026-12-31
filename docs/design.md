# Design

How Keel works, and why it is built this way.

## 1. What it is for

Keel is for people who run several things at once: founders, freelancers, anyone whose commitments arrive in conversations faster than they can be written into a board. They need something that listens, files what it heard, and brings it back at the right moment.

That leads to these goals:

- **Instant.** The network is never in the way of looking, ticking, editing or searching.
- **Quick answers.** The first words within about a second, the whole reply within two or three.
- **Capture takes no effort.** One message bar on every main screen, for text, voice and photos. Filing is the assistant's job.
- **Nothing is hidden.** Everything the assistant files can be seen, edited by hand and undone.
- **A daily rhythm.** Morning brief, evening review, reminders.
- **Private.** Each person's notes are kept apart, on the server and on a shared phone.
- **Free to run.** It fits in the free plans of Cloudflare and SurrealDB.

Not goals for now: iOS, sharing items between people, sending email.

## 2. The main decisions

### 2.1 Where the data lives
| | Approach | Trade-off |
|---|---|---|
| | Server-first: every screen asks the server | Least code in the app. Every screen waits for the network and, on a free plan, sometimes for a database to wake up. |
| | Server-first with a cache in front | Quicker, but nothing works offline. |
| **✓** | **Local-first:** the phone holds a full copy and syncs | Every screen is instant and works offline. More code in the app, and edits from two phones have to be merged. |

### 2.2 How the model changes things
| | Approach | Trade-off |
|---|---|---|
| | An agent loop with tools | Flexible, but every step is another model call. Measured at 5–11 s per message, and it depends on how well each model uses tools. |
| | JSON mode | One call, but it can't be streamed on Workers AI, and only a few older models offer it. |
| **✓** | **Action lines:** the model writes one JSON object per line, then its reply as plain text | One call. Streams. Works with any text model. A bad line loses one action, not the answer. |

### 2.3 Which database holds the notes
| | Approach | Trade-off |
|---|---|---|
| | D1 with Vectorize | Always awake and on the same platform. Notes, their links and their vectors would live in two systems. |
| **✓** | **SurrealDB** | Documents, links and vectors in one place. The free plan sleeps when idle, which local-first hides. More in [notes/surrealdb-trial.md](notes/surrealdb-trial.md). |

### 2.4 Where accounts live
| | Approach | Trade-off |
|---|---|---|
| | SurrealDB record access | One database for everything, but sign-in would wait for a sleeping database, and Better Auth has no adapter for it. |
| **✓** | **Better Auth on D1** | Sign-in is always fast. Two databases, joined by one column: the person's `space`. |

## 3. The assistant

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
- **The card tells the truth, the reply doesn't have to.** The model writes its reply before anything has happened, so sentences like "I've set both reminders" are left out (`worker/src/engine/claims.ts`). What couldn't be read is marked in the card.
- **It knows itself.** Messages about Keel come with a list of what it can and can't do, and its own brief and review times.
- **Never empty.** If there's no text, the reply is built from the recorded changes.
- **Never lost.** Messages wait on the phone when it is offline or the server fails, and manual edits never need the assistant. A half-written message is there again after a restart, and a recording that couldn't be written down is kept until it can be.

The same engine has other modes: `brief` (morning), `plan` (proposes a day for each open item, applies nothing), `steps` (breaks a task down), `catchup` (summarises a project).

**Voice.** Either a tap sends what was said, or a pause does and then it listens again (`mobile/src/voice/conversation.ts`). Speech is written down on the phone where Android can do that, and by Whisper on the server otherwise. Whisper listens for a voice first: without that it writes "You" for a few seconds of silence.

**Photos are read.** The picture goes to the model with the message. It returns a caption and any text it sees, saved on the photo's entry so it can be searched.

**Models.** `@cf/google/gemma-4-26b-a4b-it` for everything, with `@cf/meta/llama-3.3-70b-instruct-fp8-fast` as the fallback before anything has been shown. Measurements and the reasons are in [notes/model-eval.md](notes/model-eval.md).

### 3.1 What isn't built in
Three levels, and the model uses the first one that fits:

| Level | For | How |
|---|---|---|
| **Fields and types** | "Karim's number is…", "track my subscriptions" | Any fact becomes an attribute of its own (`f_phone`), so two phones can change two of them. A new sort of thing is remembered with the names of its fields, as an ordinary item of kind `type`, and the next one is filed the same way |
| **Trackers** | Timer, days since, daily check, log, goal | One attribute each (`packages/shared/src/track.ts`). They store moments, never what is left, so they are right after any time closed. The planner rings for timers and doses without a connection |
| **Mini-apps** | A bill splitter, an interval timer | `POST /tool` has a model write a page once. The phone tries it out of sight, presses its buttons, has it repaired once if something fails, and keeps it |

**The box a mini-app runs in** (`mobile/src/tool/page.ts`): a frame with `sandbox="allow-scripts"` inside a page of ours, both under a policy without connections, pictures, frames or forms. Going to another address counts as loading a frame, which that policy forbids. Asking the app whether a page may leave isn't enough: Android's web view lets it go when the answer takes too long, and a test tool did get out that way. A mini-app sees its own data and nothing else. It can save that, set an alarm, and ask a question that goes to a model without any of your notes.

**What a message needs, and no more.** The parts of the prompt about tracking, tools and Keel itself only come along when the words suggest them. A longer prompt made unrelated messages worse.

**People and companies.** A person can be in several projects, with a role in each. A project can be part of another one: company, product, project. Everything else has one home.

**Older phones.** A phone says when its brief and review are. One that doesn't is the first release, and isn't offered what it couldn't store.

## 4. The app

### 4.1 Data flow
```
screen ── reads ──▶ in-memory store ◀── loads at start ── SQLite
   └── edits ──▶ store + SQLite + outbox ── one request ──▶ POST /sync ──▶ SurrealDB
```
- Ids are made on the phone, so creating works offline and retries are safe.
- Per field, the edit that reaches the server last wins. That is usually the latest one, but not when a phone was offline for a while. An edit is an operation (`set`, `unset`), not a whole record, so two phones changing different fields don't undo each other.
- Sync runs on open, after edits (debounced) and on pull-to-refresh. It never polls, which protects the database's active-hours allowance.
- **One SQLite file per account.** Signing out closes and deletes it. If Android won't let go of the file yet, a marker beside it says whose it was, and it is deleted at the next start. Without a marker nothing is ever deleted: a phone that has lost its session looks the same as one nobody signed in on.

### 4.2 Screens
| Screen | Purpose |
|---|---|
| **Welcome, sign-in, join, reset** | An account, an invite code, and a way back in |
| **Today** | The day line, what's next, overdue, today, done. The brief and the review appear here as cards when it's time |
| **Plan** | Week load at a glance and agenda by day, or the month with a dot for each sort of thing |
| **Projects** | Every venture with its next step, open count and attention. One page each, with decisions, ideas, people and files |
| **Library** | Instant search over everything, by kind |
| **Assistant** | One or several conversations, which share one memory. A deleted one loses its words, not what was saved from them. Opens from the dock on any screen and knows which project or item you came from |
| **Item** | Edit in place, saves itself |
| **Review** | Evening shutdown: a suggested day for everything still open, all adjustable, applied at once |
| **Focus** | One task, one timer |
| **Insights** | What got done, and which venture it went to |
| **Settings, account, people, what Keel knows** | Daily rhythm, theme, app lock, sign-in details, devices, export, invites for the owner, and the assistant's standing notes about you |

### 4.3 The dock
The message bar sits above the tabs on every main screen. Capture is always one tap away, and it carries the context of the screen it was opened from.

### 4.4 Visual language
- **Ink and paper.** The interface is neutral. **Colour only ever means a venture** (eight hues, checked for colour blindness and contrast in both themes) or urgency.
- **Signature: the day line.** One thin line from morning to evening with a mark per timed item in its venture's colour and a marker for now. The same stacked-line idea shows week load and attention.
- **Type:** Geist, with tabular figures for times.
- **Icons:** Lucide, one stroke weight. No emoji.
- **Motion:** 180–280 ms, only to explain a change. Respects reduced motion.

### 4.5 Reminders
- Scheduled on the phone from the local copy, so they fire offline and need no push server. After every start everything is scheduled again, because Android drops an app's alarms when it is force-stopped.
- An item can be named in every morning brief until it is done.
- Channels: brief and review, reminders, urgent alarms (own bell, also when the phone is silent), quick capture. Answers in the notification: Done, In an hour, Tomorrow. They work while the app is closed.
- A repeating item rings on each of its coming days. "In an hour" moves only that turn, not the item's own hour, and an answer to a turn that has been dealt with already does nothing.
- "Quick capture" keeps a quiet notification that takes text without opening the app (optional).

### 4.6 Capture from elsewhere
Text, links and photos can be shared into Keel from any app. They land in the message box, so nothing is sent before the person has seen it. A home-screen widget shows what's next. It is handed the coming days in advance and redrawn every hour, so it stays right without the app running.

### 4.7 App lock
Optional. Fingerprint, face or the phone's PIN, asked for on opening and after a minute away. Turning it off needs the same proof.

## 5. The server
- **`POST /sync`** is the only way data is written. It takes changes and returns what changed since a cursor.
- **`POST /chat`** streams server-sent events. `/search` finds by meaning, `/upload` and `/files/*` handle photos, `/transcribe` handles long voice notes.
- **`POST /admin/migrate`** lets the Worker apply its own schema, so nobody types the database password. It is the only thing the maintenance token (`AUTH_TOKEN`) opens once the owner has an account.
- **The SurrealDB client is raw JSON-RPC over HTTP** with a cached sign-in token. The SDK cost more CPU than the free plan allows.

### 5.1 Accounts
- **Better Auth** on D1: email and password now, Google as soon as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set. The app asks `/health` whether to show the Google button, so that needs no new APK.
- **Password hashing runs in a Durable Object.** scrypt takes 70–90 ms of CPU. The free plan gives a Worker 10 ms per request and a Durable Object 30 s.
- **Joining takes an invite code** made by the owner. Everyone shares one free AI allowance, so the owner decides who is in.
- **Everyone has their own `space`** in SurrealDB. Every query is bound to the space of the session, never to anything in the request. Photo addresses carry the space and are checked against it.
- **Limits:** 60 messages (`DAILY_MESSAGES`) and 100 photos per person and day, none for the owner. Voice notes count by the minute.
- **The first owner** joins with a code from `pnpm --filter worker owner-code`, which uses the Cloudflare login that can also deploy the server. No web address hands one out, because whoever could ask for it would own the server. Run again later, the same command makes a code for the owner to choose a new password.
- **Forgotten passwords** are reset with a code the owner makes, good for 24 hours, because there is no mail service yet.
- **The owner sees** names, last activity and message counts. Never notes.

## 6. Known limits
- **Small models file things wrongly.** Mitigation: 64 eval cases, deterministic matching for projects and dates, receipts with undo.
- **The whole memory is kept in the phone's memory** (thousands of entries). Revisit at about 20,000.
- **Everyone shares 10,000 neurons a day.** A message costs about 18, so that is some 550 messages. Watch it as people join.
- **Android may delay notifications** for battery reasons. The app uses exact alarms (`USE_EXACT_ALARM`). Google Play allows that only for alarm and calendar apps, so a store release may have to ask for `SCHEDULE_EXACT_ALARM` instead.
- **SurrealDB Earth's free plan** includes 100 active hours a month and pauses at the limit. Syncing only when something changed keeps the use low, but how many people that is enough for hasn't been measured.

## 7. Not built
- Email: verification and self-service password reset. Needs a mail service.
- Several devices editing the same text at once. The last edit of a field wins.
- iOS.
