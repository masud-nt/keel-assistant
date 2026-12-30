// Makes a code for the owner: to take over what was stored before accounts existed or, once someone has, to choose a
// new password. It uses this project's own Cloudflare login (see wr.ps1), so whoever can deploy the server can do this.
//
//   pnpm --filter worker owner-code              the live server
//   pnpm --filter worker owner-code --staging    the copy for trying things out
//   pnpm --filter worker owner-code --local      the server on this computer
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Statement } from "../src/accounts/codes";
import { codeForOwner } from "../src/accounts/owner";

const worker = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = join(dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin", "wrangler.js");
const where = process.argv.includes("--local") ? ["--local"] : ["--remote", ...(process.argv.includes("--staging") ? ["--env", "staging"] : [])];
const space = /"OWNER_ID":\s*"([^"]+)"/.exec(readFileSync(join(worker, "wrangler.jsonc"), "utf8"))![1];

const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;

async function run({ sql, values }: Statement): Promise<Array<Record<string, unknown>>> {
  let i = 0;
  const written = sql.replace(/\?/g, () => quote(values[i++]));
  const out = execFileSync(process.execPath, [wrangler, "d1", "execute", "ACCOUNTS", ...where, "--json", "--command", written], {
    cwd: worker,
    encoding: "utf8",
    env: { ...process.env, XDG_CONFIG_HOME: resolve(worker, "..", ".wrangler-home") },
    // Wrangler has a lot to say about its configuration. When something fails, it is part of the error.
    stdio: "pipe",
  });
  return JSON.parse(out.slice(out.indexOf("[")))[0].results;
}

const { owner, code, expires } = await codeForOwner(space, run);
const until = new Date(expires).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" });
console.log(
  owner
    ? `\n${owner} owns this Keel. To choose a new password: Sign in, then "Forgot your password?", then this code:\n\n    ${code}\n\nIt works once, until ${until}.`
    : `\nNobody owns this Keel yet. Create an account in the app, then enter this code when it asks for one:\n\n    ${code}\n\nIt works once, until ${until}. Whoever uses it gets everything that is stored now, so keep it to yourself.`,
);
