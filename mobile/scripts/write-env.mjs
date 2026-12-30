// Writes mobile/.env.local with the server's address, so the app knows where to go without asking.
// Only the address: whatever is in here ends up readable inside the app, so no token or key belongs in it.
// The file is gitignored. Usage: npm run env   (API_URL=https://… for another server)
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const url = (process.env.API_URL ?? "https://pa-worker.example.workers.dev").trim().replace(/\/+$/, "");
if (!/^https?:\/\/\S+$/.test(url)) throw new Error(`not an address: ${url}`);
writeFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../.env.local"), `EXPO_PUBLIC_API_URL=${url}\n`);
console.log(`wrote mobile/.env.local (${url})`);
