// Builds Keel for Android, ready to put on a phone.
//   npm run build:apk               for everyone: talks to the live server
//   npm run build:apk -- --local    for trying a release build in the emulator, against a server on this computer
// The first run makes the key that signs the app and puts it in .secrets/. Keep a copy of it:
// Android only accepts an update that is signed with the same key.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mobile = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const secrets = resolve(mobile, "../.secrets");
const windows = process.platform === "win32";
const local = process.argv.includes("--local");
const LIVE = "https://pa-worker.example.workers.dev";
const LOCAL = "http://localhost:8787";
const url = local ? LOCAL : (process.env.API_URL ?? LIVE);

function run(command, args, options = {}) {
  const r = spawnSync(command, args, { cwd: mobile, stdio: "inherit", shell: windows && !command.endsWith(".exe"), ...options });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${command} stopped with ${r.status}`);
  return r.stdout?.toString() ?? "";
}

/** The key that proves an update comes from the same people as the app. */
function signing() {
  const [store, note] = [join(secrets, "keel-release.p12"), join(secrets, "keel-signing.json")];
  if (!existsSync(store)) {
    mkdirSync(secrets, { recursive: true });
    const password = randomBytes(24).toString("base64url");
    writeFileSync(note, JSON.stringify({ store: "keel-release.p12", alias: "keel", password }, null, 2));
    run("keytool", ["-genkeypair", "-storetype", "PKCS12", "-keystore", `"${store}"`, "-alias", "keel", "-keyalg", "RSA", "-keysize", "4096", "-validity", "10950", "-dname", "CN=Keel", "-storepass:env", "KEEL_KEY", "-keypass:env", "KEEL_KEY"], { env: { ...process.env, KEEL_KEY: password } });
    console.log(`made a new signing key: ${store}`);
  }
  const { alias, password } = JSON.parse(readFileSync(note, "utf8"));
  const as = (name, value) => [`ORG_GRADLE_PROJECT_android.injected.signing.${name}`, value];
  return Object.fromEntries([as("store.file", store), as("store.password", password), as("key.alias", alias), as("key.password", password)]);
}

const sdk = process.env.ANDROID_HOME ?? join(homedir(), windows ? "AppData/Local/Android/Sdk" : "Library/Android/sdk");
const key = signing();
run("node", ["scripts/write-env.mjs"], { env: { ...process.env, API_URL: url } });
try {
  run("npx", ["expo", "prebuild", "--platform", "android", "--no-install"]);
  // Android refuses plain http outside of debug builds. Only the local variant needs it.
  const manifest = join(mobile, "android/app/src/main/AndroidManifest.xml");
  const plain = readFileSync(manifest, "utf8").replace(' android:usesCleartextTraffic="true"', "");
  writeFileSync(manifest, local ? plain.replace("<application ", '<application android:usesCleartextTraffic="true" ') : plain);

  run(
    windows ? `"${join(mobile, "android/gradlew.bat")}"` : "./gradlew",
    [
      // The address is compiled into the app, and Gradle doesn't know that a different one means bundling again.
      ":app:createBundleReleaseJsAndAssets", "--rerun", "assembleRelease",
      `-PreactNativeArchitectures=${local ? "x86_64" : "arm64-v8a,armeabi-v7a"}`,
      '"-Dorg.gradle.jvmargs=-Xmx2560m -XX:MaxMetaspaceSize=1g"', "-Pkotlin.compiler.execution.strategy=in-process", "--max-workers=4", "--priority=low", "--build-cache", "--console=plain",
    ],
    { cwd: join(mobile, "android"), env: { ...process.env, ...key, ANDROID_HOME: sdk, NODE_ENV: "production" } },
  );
} finally {
  if (local) run("node", ["scripts/write-env.mjs"]);
}

const { version } = JSON.parse(readFileSync(join(mobile, "app.json"), "utf8")).expo;
const built = join(mobile, "android/app/build/outputs/apk/release/app-release.apk");
check(built);
mkdirSync(join(mobile, "dist"), { recursive: true });
const out = join(mobile, "dist", `keel-${version}${local ? "-local" : ""}.apk`);
copyFileSync(built, out);
console.log(`\n${out}\n${(statSync(out).size / 1e6).toFixed(1)} MB, sha256 ${createHash("sha256").update(readFileSync(out)).digest("hex")}`);

/** Looks inside the finished app: signed with our key, talking to the right server, the alarm sound in it, and nothing secret. */
function check(apk) {
  const tools = join(sdk, "build-tools", readdirSync(join(sdk, "build-tools")).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).pop());
  const signer = run(windows ? `"${join(tools, "apksigner.bat")}"` : join(tools, "apksigner"), ["verify", "--print-certs", `"${apk}"`], { stdio: ["ignore", "pipe", "inherit"] });
  if (!/CN=Keel\b/.test(signer)) throw new Error("the app isn't signed with Keel's key");
  const aapt = join(tools, windows ? "aapt2.exe" : "aapt2");
  const look = { stdio: ["ignore", "pipe", "inherit"], shell: false, maxBuffer: 1 << 28 };
  if (!run(aapt, ["dump", "resources", apk], look).includes("raw/keel_bell")) throw new Error("the alarm sound is missing");
  const dir = mkdtempSync(join(tmpdir(), "keel-apk-"));
  try {
    run(windows ? join(process.env.SystemRoot, "System32/tar.exe") : "tar", ["-xf", apk, "-C", dir]);
    const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
    const holds = (text) => files.filter((f) => readFileSync(f).includes(text));
    if (!holds(url).length) throw new Error(`the app doesn't know ${url}`);
    if (!local && holds(LOCAL).length) throw new Error("the app still points at a server on this computer");
    // Folders in there hold other things, like backups of notes.
    for (const name of readdirSync(secrets, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => f.name)) {
      const words = name.endsWith(".p12") ? [] : readFileSync(join(secrets, name), "utf8").split(/[\s"',:{}]+/).filter((w) => w.length >= 16 && !w.includes("release"));
      for (const w of words) if (holds(w).length) throw new Error(`something from .secrets/${name} is inside the app`);
    }
    console.log(`checked ${files.length} files: signed with Keel's key, talks to ${url}, no secrets inside`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
