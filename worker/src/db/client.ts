/**
 * A small SurrealDB client over HTTP. The official SDK makes three round trips per request (version check, password
 * sign-in, query), and the sign-in is slow on purpose. This keeps the sign-in token between requests, so a request
 * costs exactly one.
 */
export type DbConfig = {
  url: string;
  ns: string;
  db: string;
  user: string;
  pass: string;
  /** "database" in production; "root" for a local server. */
  authLevel?: "root" | "database";
};

export class DbError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DbError";
  }
}

export type StatementResult = { result: unknown; error?: undefined } | { error: string; result?: undefined };
export type Db = {
  /** Runs statements and returns one result for each. Throws on the first that failed. */
  query<T extends unknown[] = unknown[]>(sql: string, vars?: Record<string, unknown>): Promise<T>;
  /** The same, but hands failed statements back instead of throwing. */
  run(sql: string, vars?: Record<string, unknown>): Promise<StatementResult[]>;
};

// Only finished values are kept between requests: a Worker may not wait on another request's promise.
const tokens = new Map<string, { token: string; expires: number }>();
export const forgetTokens = (): void => tokens.clear();

const RENEW_BEFORE_S = 60;
const TIMEOUT_MS = 25_000;
/** What the other statements of a failed transaction report. The interesting error is the one that isn't this. */
const KNOCK_ON = /was not executed due to|aborted due to a prior error/i;
export const isKnockOn = (error: string): boolean => KNOCK_ON.test(error);

export function createDb(cfg: DbConfig, fetchImpl: typeof fetch = fetch): Db {
  const endpoint = `${cfg.url.replace(/^ws/, "http").replace(/\/(rpc\/?)?$/, "")}/rpc`;
  const key = [endpoint, cfg.ns, cfg.db, cfg.user].join("|");
  let signingIn: Promise<string> | undefined;

  const post = (method: string, params: unknown[], headers: Record<string, string> = {}) =>
    fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
      body: JSON.stringify({ id: 1, method, params }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

  async function signIn(): Promise<string> {
    const scope = cfg.authLevel === "root" ? {} : { ns: cfg.ns, db: cfg.db };
    const res = await post("signin", [{ ...scope, user: cfg.user, pass: cfg.pass }]);
    const body = (await res.json().catch(() => null)) as { result?: string | { token?: string; access?: string }; error?: { message?: string } } | null;
    const token = typeof body?.result === "string" ? body.result : (body?.result?.token ?? body?.result?.access);
    if (!token) throw new DbError(`sign-in failed: ${body?.error?.message ?? `HTTP ${res.status}`}`);
    tokens.set(key, { token, expires: expiryOf(token) });
    return token;
  }

  async function token(): Promise<string> {
    const known = tokens.get(key);
    if (known && known.expires - RENEW_BEFORE_S > Date.now() / 1000) return known.token;
    signingIn ??= signIn().finally(() => (signingIn = undefined));
    return signingIn;
  }

  async function run(sql: string, vars: Record<string, unknown> = {}): Promise<StatementResult[]> {
    // Parameters sent as plain JSON are re-read by the server, which turns text like "2026-12-31" into a date and
    // "person:x" into a record. Text decoded by the database itself stays text.
    const names = Object.keys(vars).filter((k) => vars[k] !== undefined);
    const setup = names.length ? ["LET $vars = encoding::json::decode($json)", ...names.map((k) => `LET $${k} = $vars.${k}`)] : [];
    const statements = [...setup, sql].join("; ");
    const params = names.length ? { json: whole(JSON.stringify(vars)) } : {};
    for (let attempt = 0; ; attempt++) {
      const res = await post("query", [statements, params], { Authorization: `Bearer ${await token()}`, "Surreal-NS": cfg.ns, "Surreal-DB": cfg.db });
      if (res.status === 401 && attempt === 0) {
        tokens.delete(key);
        continue;
      }
      if (!res.ok) throw new DbError(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const body = (await res.json()) as { result?: Array<{ status: string; result: unknown }>; error?: { message?: string } };
      if (!Array.isArray(body.result)) throw new DbError(body.error?.message ?? "the database sent an unexpected answer");
      const lost = body.result.slice(0, setup.length).find((s) => s.status !== "OK");
      if (lost) throw new DbError(`the values could not be read: ${lost.result}`);
      return body.result.slice(setup.length).map((s) => (s.status === "OK" ? { result: s.result } : { error: String(s.result) }));
    }
  }

  return {
    run,
    async query<T extends unknown[]>(sql: string, vars?: Record<string, unknown>): Promise<T> {
      const results = await run(sql, vars);
      const errors = results.flatMap((r) => (r.error === undefined ? [] : [r.error]));
      if (errors.length) throw new DbError(errors.find((e) => !isKnockOn(e)) ?? errors[0]);
      return results.map((r) => r.result) as T;
    },
  };
}

/** Half an emoji (from text cut at the wrong place) is written as an escape in JSON, and the database won't read it. */
const whole = (json: string): string => json.replace(/\\(?:\\|u[dD][89a-fA-F][0-9a-fA-F]{2})/g, (m) => (m === "\\\\" ? m : "\\ufffd"));

function expiryOf(jwt: string): number {
  try {
    const payload = JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { exp?: number };
    return payload.exp ?? 0;
  } catch {
    return 0;
  }
}
