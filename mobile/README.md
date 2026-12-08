# Assistant: Android app

Expo SDK 58 / React Native 0.88. The app talks only to the Worker API (`worker/`).

## Install on your phone
1. Build the APK: `cd mobile/android && ./gradlew assembleRelease`. The output is copied to `mobile/dist/assistant-<date>.apk`.
2. Copy the APK to the phone and open it. Allow "install unknown apps" for your file manager when Android asks.
3. Open **Assistant**. It starts on **Settings**:
   - **Server URL:** `https://pa-worker.<your-subdomain>.workers.dev`
   - **Token:** the API token (the value in `.secrets/auth-token.txt` on your PC)
   - Tap **Test connection** until it shows **Connected**, then **Save connection**.
   - Set **Timezone** (e.g. `Asia/Dhaka`) and the brief/review times, then **Save preferences**.

The URL and token are stored in the phone's secure storage. Nothing secret is built into the APK.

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
