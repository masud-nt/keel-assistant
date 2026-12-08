# Setting up on another PC

## Not in git: bring these yourself (via a password manager, not email)
| What | Where it lives here | Needed for |
|---|---|---|
| **API token** | `.secrets/auth-token.txt` | Building the APK with the server built in (`npm run env`), calling the API from scripts |
| **SurrealDB `pa_worker` password** | your memory or password manager | Only for `db:apply` (schema changes) |

Everything else either lives in the cloud or is recreated on the new PC:
- Cloudflare Worker secrets
- the SurrealDB Earth data
- the R2 photos
- the simulator

## Steps
1. **Tools:**
   - Git with an SSH key on GitHub, Node 22+, pnpm 10, Docker Desktop
   - Android Studio (SDK 36+, JDK 17, NDK 27, an emulator)
2. **Clone and install:**
   ```powershell
   git clone git@github.com:masud-nt/keel-assistant.git
   cd personal-assistant
   pnpm install
   cd mobile; npm install; cd ..
   ```
3. **Token:** create `.secrets\auth-token.txt` with the API token (no newline).
4. **Cloudflare login, personal account only:**
   - Run `.\wr.ps1 worker login`, sign in, and tick **only** the personal account.
   - It's stored in `.wrangler-home/` (gitignored).
   - Always use `.\wr.ps1 <dir> …`, never plain `wrangler`.
5. **Local dev values:** copy `worker\.dev.vars.example` to `worker\.dev.vars`.
   - Keep `AUTH_TOKEN=devtoken`.
   - Add `ALLOW_DEV_OVERRIDES=1` for evals.
6. **Local database for tests:**
   ```powershell
   docker run -d --name pa-surreal -p 8000:8000 surrealdb/surrealdb:v4 start --user root --pass root memory
   ```
   Then `pnpm test` and `pnpm --filter worker test:repo` should both pass.
7. **Android build on Windows (long paths):**
   - The Android SDK's CMake 3.22.1 ships ninja 1.10.2, which fails on paths over 260 characters.
   - Fix:
     ```powershell
     & "$env:ANDROID_HOME\cmdline-tools\latest\bin\sdkmanager.bat" "cmake;4.1.2"
     ```
     then copy `cmake\4.1.2\bin\ninja.exe` over `cmake\3.22.1\bin\ninja.exe` (keep a backup).
   - Also make sure Windows long paths are enabled (`LongPathsEnabled=1`).
8. **APK:** `cd mobile; npm run build:apk`. The first run needs `npx expo prebuild --platform android`.

## Where things stand
- **Design:** `docs/superpowers/specs/2026-12-08-personal-assistant-design.md`
- **Plans 1–3:** done and merged; see `docs/superpowers/plans/`. **Next is Plan 4:** morning brief, evening review, reminders and notifications.
- **SurrealDB Earth test:** `docs/notes/surreal-gate.md`. Log the daily active-hours reading. After 7 days, write the verdict and stop `pa-gate-sim`.
- **Model choice:** `docs/notes/model-eval.md` (gpt-oss-120b).
