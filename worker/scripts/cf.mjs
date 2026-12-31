// Runs Wrangler with an up-to-date configuration and a Cloudflare login that belongs to this project only
// (in .wrangler-home/, not in git), so it never uses the login of another account by accident.
//   pnpm cf login
//   pnpm cf deploy
//   pnpm cf secret put AUTH_TOKEN
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { writeConfig } from "./config.mjs";

const worker = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = join(dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin", "wrangler.js");
const args = process.argv.slice(2);

try {
  writeConfig(args);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
// Wrangler wants to hear which copy is meant, now that there is a second one.
const says = args.some((a) => /^(--env|-e)(=|$)/.test(a));
const which = !says && ["deploy", "secret"].includes(args[0]) ? ["--env="] : [];
const r = spawnSync(process.execPath, [wrangler, ...args, ...which], {
  cwd: worker,
  stdio: "inherit",
  env: { ...process.env, XDG_CONFIG_HOME: resolve(worker, "../.wrangler-home") },
});
process.exit(r.status ?? 1);
