import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

/** The server the app talks to: API_URL when it is set, or else PUBLIC_URL from the .env at the top of the repository. */
export function serverUrl() {
  const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../.env");
  const url = (process.env.API_URL ?? (existsSync(file) ? parseEnv(readFileSync(file, "utf8")).PUBLIC_URL : undefined) ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s<>]+$/.test(url)) throw new Error("set PUBLIC_URL in .env to your server's address first (see .env.example)");
  return url;
}
