// Makes worker/wrangler.jsonc from wrangler.template.jsonc and the .env at the top of the repository.
// Wrangler reads database ids from its configuration file only, so this is how they stay out of git.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const worker = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Good enough for a server on this computer, where .dev.vars has the rest. */
const LOCAL = {
  WORKER_NAME: "keel",
  MEDIA_BUCKET: "keel-media",
  PUBLIC_URL: "http://localhost:8787",
  D1_DATABASE_ID: "00000000-0000-0000-0000-000000000000",
  STAGING_PUBLIC_URL: "http://localhost:8787",
  STAGING_D1_DATABASE_ID: "00000000-0000-0000-0000-000000000000",
};

/** What has to be set before a command may touch Cloudflare. */
export function needed(args) {
  const staging = args.some((a, i) => a === "--env=staging" || (a === "staging" && ["--env", "-e"].includes(args[i - 1])));
  const names = staging ? ["STAGING_PUBLIC_URL", "STAGING_D1_DATABASE_ID"] : ["PUBLIC_URL", "D1_DATABASE_ID"];
  if (args[0] === "deploy") return names;
  return args[0] === "d1" && args.includes("--remote") ? [names[1]] : [];
}

/** Fills in the template. Throws when something in `required` is missing or still says <your-subdomain>. */
export function render(template, env, required = []) {
  const set = Object.fromEntries(Object.entries(env).filter(([, v]) => v?.trim()).map(([k, v]) => [k, v.trim()]));
  const missing = required.filter((name) => !set[name] || /[<>]/.test(set[name]));
  if (missing.length) throw new Error(`set ${missing.join(" and ")} in .env first (see .env.example)`);
  return template.replace(/\$\{([A-Z0-9_]+)\}/g, (_, name) => {
    const value = set[name] ?? LOCAL[name];
    if (value === undefined) throw new Error(`the template asks for ${name}, which has no value`);
    if (/["\\\n]/.test(value)) throw new Error(`${name} has a character that can't be used here`);
    return value;
  });
}

export function writeConfig(args = []) {
  const file = resolve(worker, "../.env");
  const env = { ...(existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {}), ...Object.fromEntries(Object.keys(LOCAL).flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : []))) };
  const template = readFileSync(resolve(worker, "wrangler.template.jsonc"), "utf8").replace(/^\/\/.*\n/, "// Made by scripts/config.mjs. Change wrangler.template.jsonc or .env instead.\n");
  writeFileSync(resolve(worker, "wrangler.jsonc"), render(template, env, needed(args)));
}
