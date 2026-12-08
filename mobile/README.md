# Assistant: Android app

Expo SDK 58 / React Native 0.88. The app talks only to the Worker API (`worker/`).

## Install on your phone
1. Build the APK: `cd mobile && npm run build:apk`.
   - `npm run env` first writes `mobile/.env.local` (gitignored) with the production server URL and the API token from `.secrets/auth-token.txt`. Expo builds both into the app.
   - The output is `mobile/android/app/build/outputs/apk/release/`. Copy it to `mobile/dist/` if you like.
2. Copy the APK to the phone and open it. Allow "install unknown apps" for your file manager when Android asks.
3. Open **Assistant**. It connects to your server straight away, with no setup.

**Settings → Connection** stays available as an override, e.g. for a local dev server or a new token. A saved override wins over the built-in values. This is a personal-use convenience until real sign-in replaces it.

## Using it
- **Chat:**
  - Type anything: a task, an idea, a decision, a note.
  - 🎤 **tap** for live dictation, or **press and hold** to record a longer note (transcribed on the server, up to 10 minutes).
  - 📷 / 🖼 to attach photos (up to 10).
  - Every reply shows what was saved. **Undo** reverts it.
- **Today:** overdue, due-today and urgent items. Tick to mark as done, tap to open.
- **Item:** edit the title, notes, status and due time. Shows links and photos.

## Development
- `npm test`: unit and component tests (jest-expo).
- `npm run typecheck`
- **Emulator against a local stack:**
  - Run `docker start pa-surreal` and `wrangler dev` (in `worker/`, via `..\wr.ps1 worker dev`).
  - Run `npx expo start --localhost`.
  - Run `adb reverse tcp:8081 tcp:8081` and `adb reverse tcp:8787 tcp:8787`.
  - In the dev menu, set the bundle location to `localhost:8081`.
  - In the app, use URL `http://localhost:8787` and the test token from `worker/.dev.vars`.
- **Windows long paths:**
  - The native build needs ninja ≥ 1.12 (the Android SDK's CMake 3.22.1 ships 1.10.2).
  - Install `cmake;4.1.2` with sdkmanager and copy its `ninja.exe` over the 3.22.1 one (keep a backup).
