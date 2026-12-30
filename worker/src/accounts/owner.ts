import { inviteCode, passwordCode, type Statement } from "./codes";

/**
 * A code for the owner: to take over the data from before accounts existed, or once someone has, to choose a new
 * password. No web address gives one out, because whoever could ask for it would own everything.
 * `scripts/owner-code.ts` runs this with the Cloudflare login that can also deploy the server.
 */
export async function codeForOwner(space: string, run: (statement: Statement) => Promise<Array<Record<string, unknown>>>): Promise<{ owner?: string; code: string; expires: string }> {
  const [owner] = await run({ sql: "SELECT u.id, u.name FROM member m JOIN user u ON u.id = m.user_id WHERE m.space = ?", values: [space] });
  const { code, expires, save } = owner ? await passwordCode(String(owner.id)) : await inviteCode("Owner", { role: "owner", space });
  for (const statement of save) await run(statement);
  return { owner: owner && String(owner.name), code, expires };
}
