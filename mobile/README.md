# Keel for Android

Expo SDK 58, React Native 0.88. Talks only to the server in `worker/`.

## Make an APK
```powershell
npm run build:apk
```
The result is `dist/keel-<version>.apk`, ready to send to someone. The script
1. takes the server's address from `PUBLIC_URL` in the `.env` at the top of the repository ([self-hosting guide](../docs/self-hosting.md)) and writes it into `.env.local`. Nothing secret goes into the app: everyone signs in.
2. makes the Android project from `app.json` and builds it for 64-bit and 32-bit phones.
3. signs it with Keel's own key and looks inside the result: right key, right server, alarm sound present, nothing from `.secrets/`.

**The signing key** is made on the first run: `.secrets/keel-release.p12`, with its password in `.secrets/keel-signing.json`. **Keep a copy of both somewhere safe.** Android only installs an update that is signed with the same key. Without it, everybody has to remove Keel and install it again.

Before a new version, raise `version` and `android.versionCode` in `app.json`.

`npm run build:apk -- --local` makes a release build for the emulator that talks to a server on this computer.

## Install it
1. Open the APK on the phone, for example from Google Drive. Allow "install unknown apps" when Android asks.
2. Create an account and enter an invite code. The owner makes those in **Settings → People**.

On phones that are strict about batteries (Xiaomi, Oppo, Vivo, some Samsungs), also set Keel's battery use to "unrestricted", or they may hold back reminders.

## Development
```powershell
npm install
npx expo prebuild --platform android --no-install
cd android; .\gradlew.bat assembleDebug -PreactNativeArchitectures=x86_64; cd ..
adb install -r android\app\build\outputs\apk\debug\app-debug.apk
adb reverse tcp:8081 tcp:8081; adb reverse tcp:8787 tcp:8787
$env:EXPO_PUBLIC_API_URL="http://localhost:8787"; npx expo start --localhost
```
**Set `EXPO_PUBLIC_API_URL`.** Without it the app uses the address in `.env.local`, which is the live server.

- `npm test`, `npm run typecheck`, `npm run lint`
- `scripts/draw-icons.mjs` draws the icons, `scripts/make-bell.mjs` makes the alarm sound.

### Where things are
| Folder | What |
|---|---|
| `src/app` | The pages |
| `src/core` | Starts, switches and closes an account. `Core` is everything that belongs to one signed-in person |
| `src/data` | The copy on the phone: store, SQLite, outbox, sync, and what the screens work out from it |
| `src/assistant` | Conversation, message box, native blocks, sharing in |
| `src/account` | Session, sign-in, account sheets, export |
| `src/notify` | Which reminders to set, and answers to them |
| `src/ui`, `src/theme` | The design system |
| `src/widget` | The home screen widget |

### Worth knowing
- **Windows long paths:** the native build needs ninja 1.12 or newer, and the Android SDK's CMake 3.22.1 brings 1.10.2. Install `cmake;4.1.2` with sdkmanager and copy its `ninja.exe` over the older one (keep a backup).
- **Notification channels** keep the sound they were first made with. To hear a change, install the app fresh.
- **Release builds leave out resources nobody refers to.** `plugins/keep-sounds.js` protects the alarm sound.
- **The widget** is redrawn every hour because `plugins/redraw-widget.js` asks Android to. expo-widgets has no setting for it.
- **Timers stand still while the app isn't in front.** Use `soon` from `src/util/soon.ts` for anything that has to happen: it runs at once in the background and on the way out.
- **A notification button reports to a background task and, while the app is alive, to a listener too.** The task gets the attached data as text (`dataString`). `src/notify/expo.ts` handles both.
- **`clearSharedPayloads` also deletes the copies of shared files**, so read them first.
- **React Native 0.88** measures a text field only when it is first drawn. Use `Field` or `EditText` from `src/ui/bits.tsx`, which keep their own height.
