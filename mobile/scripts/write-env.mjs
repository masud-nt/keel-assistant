// Writes mobile/.env.local with the server's address, so the app knows where to go without asking.
// Only the address: whatever is in here ends up readable inside the app, so no token or key belongs in it.
// The file is gitignored. The address is PUBLIC_URL in the .env at the top of the repository.
// Usage: npm run env   (API_URL=https://… for another server)
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serverUrl } from "./server-url.mjs";

const url = serverUrl();
writeFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../.env.local"), `EXPO_PUBLIC_API_URL=${url}\n`);
console.log(`wrote mobile/.env.local (${url})`);
