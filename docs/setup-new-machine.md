# Setting up on another PC

## Not in git: bring these yourself (via a password manager, not email)
| What | Where it lives here | Needed for |
|---|---|---|
| **App signing key** | `.secrets/keel-release.p12` and `.secrets/keel-signing.json` | Building updates that people can install over the app they have. **Can't be made again.** |
| **Maintenance token** | `.secrets/auth-token.txt` | `POST /admin/migrate` on the live server: applying the database schema |
| **SurrealDB `pa_worker` password** | your password manager | Only if you want to connect to the database directly. The server applies its own schema. |

Everything else either lives in the cloud or is recreated on the new PC: the server's secrets, the notes in SurrealDB Earth, the accounts in D1 and the photos in R2.

## Steps
1. **Tools:**
   - Git with an SSH key on GitHub, Node 22+, pnpm 10, Docker Desktop
   - Android Studio (SDK 36+, JDK 17, NDK 27, an emulator)
2. **Clone and install:**
   ```powershell
   git clone git@github.com:masud-nt/keel-assistant.git
   ```
   ```powershell
   cd personal-assistant; pnpm install; cd mobile; npm install; cd ..
   ```
3. **Secrets:** put the three files from the table into `.secrets\`.
4. **Cloudflare login, personal account only:**
   - Run `.\wr.ps1 worker login`, sign in, and tick **only** the personal account.
   - It's stored in `.wrangler-home/` (gitignored).
   - Always use `.\wr.ps1 <dir> …`, never plain `wrangler`.
5. **Local server:** see "Try it locally" in the [readme](../README.md). It uses port 8010 for SurrealDB, because 8000 is often taken.
6. **Android build on Windows (long paths):**
   - The Android SDK's CMake 3.22.1 ships ninja 1.10.2, which fails on paths over 260 characters.
   - Install the newer one:
     ```powershell
     & "$env:ANDROID_HOME\cmdline-tools\latest\bin\sdkmanager.bat" "cmake;4.1.2"
     ```
     Then copy `cmake\4.1.2\bin\ninja.exe` over `cmake\3.22.1\bin\ninja.exe` (keep a backup).
   - Also make sure Windows long paths are enabled (`LongPathsEnabled=1`).
7. **APK:** `cd mobile; npm run build:apk`. See the [app's readme](../mobile/README.md).

## The live server
| | |
|---|---|
| Address | `https://pa-worker.example.workers.dev` |
| Deploy | `.\wr.ps1 worker deploy` |
| Accounts database (D1) | `keel-accounts`. Changes: `.\wr.ps1 worker d1 migrations apply keel-accounts --remote` |
| Notes (SurrealDB Earth) | Changes: `POST /admin/migrate` with the maintenance token |
| Photos (R2) | `pa-media` |
| Secrets | `AUTH_TOKEN`, `BETTER_AUTH_SECRET`, `SURREAL_URL`, `SURREAL_USER`, `SURREAL_PASS`, later `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` |
| Test copy | `pa-worker-staging`, with its own empty accounts database and made-up people only: `.\wr.ps1 worker deploy --env staging` |

### If you forget your own password
Everybody else gets a code from you, in **Settings → People**. This makes one for you:
```powershell
pnpm --filter worker owner-code
```
Before anyone owns the server, the same command makes the code that turns the first account into the owner's and gives it everything stored so far.

### Replacing the maintenance token
It is built into the APK of version 1, where it opened everything. Since you have an account it only opens `/admin/migrate`. Once nobody uses version 1 any more, replace it:
```powershell
$t=[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)); Set-Content .secrets\auth-token.txt $t -NoNewline; $t | .\wr.ps1 worker secret put AUTH_TOKEN
```

### Sign in with Google
Not connected yet. The app shows the button by itself once the server has both secrets.
1. In the [Google Cloud console](https://console.cloud.google.com/apis/credentials), make an **OAuth client ID** of the type **Web application**.
2. As authorised redirect URI, enter `https://pa-worker.example.workers.dev/api/auth/callback/google`.
3. Store both values. Each command asks for the value:
   ```powershell
   .\wr.ps1 worker secret put GOOGLE_CLIENT_ID
   ```
   ```powershell
   .\wr.ps1 worker secret put GOOGLE_CLIENT_SECRET
   ```
4. While the consent screen is in "Testing", only the addresses you list there can sign in. Publish it for everyone else.

## Where things stand
- **Design:** `docs/design.md`
- **Model choice:** `docs/notes/model-eval.md`
- **SurrealDB Earth:** `docs/notes/surreal-gate.md`
- **Next:** a mail service for reset emails, then a store release.
