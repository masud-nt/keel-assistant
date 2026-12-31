# Run your own Keel

From nothing to the app on your phone, on free plans. Set aside an hour or two; the first Android build is the slow part.

| You need | For | Plan |
|---|---|---|
| [Cloudflare](https://dash.cloudflare.com/sign-up) account | The server, the AI models, accounts (D1) and photos (R2) | Free |
| [SurrealDB](https://studio.surrealdb.com) account | The notes | Earth, Free |
| Node 22+, [pnpm](https://pnpm.io/installation) 10, Git | Running the commands | |
| Android Studio with SDK 36, NDK 27 and JDK 17 | Building the app | |

R2 may ask for a payment method when you switch it on, even though Keel stays within the free amount.

Run every command from the top of the repository unless it says otherwise. `pnpm cf …` is Wrangler, Cloudflare's command line tool, with this project's own login and settings.

## 1. Get the code
```bash
git clone https://github.com/masud-nt/keel-assistant.git
cd keel-assistant
pnpm install
```

## 2. The database for notes
1. In [SurrealDB Studio](https://studio.surrealdb.com), go to **Instances → Deploy new instance**. Keep **SurrealDB Earth** as the region, and pick where your data may be kept: that can't be changed later. Then open the instance's query editor.
2. Create a namespace and a database, both called `main`, and select them.
3. Make a login for the server, with a long password of your own:
   ```sql
   DEFINE USER keel ON DATABASE PASSWORD "<a long password>" ROLES EDITOR;
   ```
4. Note the instance's address: `https://<instance-id>.surrealdb.earth`. Studio may show it as `wss://<instance-id>.surrealdb.earth/rpc`; use the `https://` form without `/rpc`. You need it, the name `keel` and the password in step 5.

## 3. Cloudflare
1. Sign in. If you have several Cloudflare accounts, tick only the one Keel should live in.
   ```bash
   pnpm cf login
   ```
2. Create the accounts database and the place for photos. For the second command, R2 has to be switched on in the dashboard first.
   ```bash
   pnpm cf d1 create keel-accounts
   pnpm cf r2 bucket create keel-media
   ```
   If Wrangler offers to add anything to your configuration, say no. The next step does that.
3. Copy `.env.example` to `.env` and fill in:
   - `D1_DATABASE_ID`: the `database_id` that the first command printed
   - `PUBLIC_URL`: `https://keel.<your-subdomain>.workers.dev`. You find your subdomain in the dashboard, under **Workers & Pages**.

`.env` stays on your computer. It says where your server is, and holds no passwords.

## 4. Put the server online
```bash
pnpm cf d1 migrations apply ACCOUNTS --remote
pnpm cf deploy
```

## 5. Its secrets
Make two random values. Run this twice, and keep the one for `AUTH_TOKEN` in your password manager:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```
Then store all five. Each command asks for the value, so it doesn't end up in your terminal's history.

| Command | Value |
|---|---|
| `pnpm cf secret put BETTER_AUTH_SECRET` | The first random value. It signs people's sessions |
| `pnpm cf secret put AUTH_TOKEN` | The second one. It is for maintenance only |
| `pnpm cf secret put SURREAL_URL` | The instance's address |
| `pnpm cf secret put SURREAL_USER` | `keel` |
| `pnpm cf secret put SURREAL_PASS` | The password from step 2 |

## 6. Create the tables and check
Put your own address and `AUTH_TOKEN` in:
```bash
curl -X POST -H "Authorization: Bearer <AUTH_TOKEN>" https://keel.<your-subdomain>.workers.dev/admin/migrate
curl https://keel.<your-subdomain>.workers.dev/health
```
The first one answers `{"ok":true}`, the second one something like `{"ok":true,"version":2,"google":false,"invites":true}`. In PowerShell, write `curl.exe` instead of `curl`.

## 7. Build the app
```bash
cd mobile
npm install
npm run build:apk
```
The result is `mobile/dist/keel-<version>.apk`. The address in it comes from your `.env`.

- **Back up `.secrets/`.** The first build makes the key that signs your app. Without it, nobody can install an update over the app they have.
- **Windows:** the build can fail on long paths. The fix is under "Worth knowing" in the [app's readme](../mobile/README.md).
- If you want to give your version to others, change `name` and `android.package` in `mobile/app.json`, so it can be installed next to other copies of Keel.

## 8. Make it yours
1. Copy the APK to your phone, open it and allow the installation.
2. Get your owner code:
   ```bash
   pnpm --filter worker owner-code
   ```
3. In the app, create an account and enter that code when it asks for an invite. It works once and makes you the owner.
4. Invite others under **Settings → People → Invite someone**.

## Later
### Sign in with Google
The app shows the button by itself once the server has both secrets. No new APK is needed.
1. In the [Google Cloud console](https://console.cloud.google.com/apis/credentials), create an **OAuth client ID** of the type **Web application**.
2. As authorised redirect URI, enter your `PUBLIC_URL` followed by `/api/auth/callback/google`.
3. Store both values:
   ```bash
   pnpm cf secret put GOOGLE_CLIENT_ID
   pnpm cf secret put GOOGLE_CLIENT_SECRET
   ```
4. While the consent screen is in "Testing", only the addresses you list there can sign in.

### Settings
These are in `worker/wrangler.template.jsonc`. Run `pnpm cf deploy` after a change.

| Setting | What it does |
|---|---|
| `INVITE_ONLY` | `"1"`: joining takes an invite code. `"0"`: anyone who has the app can join and use your AI allowance |
| `DAILY_MESSAGES` | Messages per person and day. The owner has no limit |
| `ASSISTANT_MODELS` | The models to try, best first |
| `VISION_MODEL` | The model that reads photos |
| `TOOL_MODELS` | The models that write mini-apps, best first. The next one repairs what the first got wrong |

### Updates
The server first, then the database, then the app.
```bash
git pull
pnpm install
pnpm cf d1 migrations apply ACCOUNTS --remote
pnpm cf deploy
```
Then run the `/admin/migrate` call from step 6 again. It is safe to repeat.

### A forgotten password
Everybody else gets a code from the owner, in **Settings → People**. For the owner, `pnpm --filter worker owner-code` makes one.

### A second server to try things on
Create another D1 database, fill in the two `STAGING_…` values in `.env`, and add `--env staging` to the migration, secret and deploy commands. It needs its own `BETTER_AUTH_SECRET` and `AUTH_TOKEN`. As it comes, it has no photo storage.

## Using another database
SurrealDB is a choice, not a requirement. The notes can live in Cloudflare D1, Postgres or any other database a Worker can reach. The app doesn't change, because it only talks to the server.

- **What to replace:** the `Store` type in `worker/src/db/store.ts`. It has six functions: `sync`, `unembedded`, `setEmbeddings`, `nearest`, `resetEmbeddings` and `erase`. Plug yours in, along with its own `migrate`, in `worker/src/index.ts`.
- **What to aim for:** `worker/test/db/store.test.ts` describes how a store has to behave, and `worker/test/helpers/memory-store.ts` is a small one to start from.
- **Search by meaning** needs vectors: Vectorize next to D1, or pgvector in Postgres. If `nearest` returns nothing, the rest still works, and the assistant relies on the phone's own search.
- **D1** is already there for accounts, so with it you need no second provider. **Postgres** is reached through Hyperdrive or a driver that works over HTTP.

Keel itself is only built and tested with SurrealDB. If you get another one working, a pull request is welcome.

## What the free plans allow
- **AI:** Cloudflare gives everybody 10,000 neurons a day, and a message takes about 18, so your whole server has room for some 550 messages.
- **Notes:** SurrealDB's free plan has 100 active hours a month. At the limit it pauses until the next month and keeps your data. It also sleeps when nobody uses it, so the first sync after that takes 4 to 7 seconds. The app doesn't wait for it.

The [readme](../README.md#the-free-stack-and-its-limits) has the limits of every part.

## When something doesn't work
| What you see | Usual cause |
|---|---|
| `set … in .env first` | `.env` is missing, or still has an example value |
| `/health` works, `/admin/migrate` answers 401 | The token in the command isn't the one stored as `AUTH_TOKEN` |
| `/admin/migrate` answers 500 | One of the three `SURREAL_…` secrets is wrong, or the user was made outside `main`/`main`. `pnpm cf tail` shows the reason |
| "Today's free allowance is used up" | The day's neurons are used up. They come back at 00:00 UTC |
| Reminders come late | Set the app's battery use to "unrestricted" on the phone |
