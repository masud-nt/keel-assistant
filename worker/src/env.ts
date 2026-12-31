import type { Hasher } from "./accounts/hasher";

export type Env = {
  AI: Ai;
  MEDIA: R2Bucket;
  /** Accounts, invites and daily counts. What people store is in SurrealDB. */
  ACCOUNTS: D1Database;
  /** Hashes passwords, which takes longer than a Worker on the free plan may compute. */
  HASHER: DurableObjectNamespace<Hasher>;
  /** Where this server is reachable, for example https://keel.example.com. Google sends people back here. */
  PUBLIC_URL: string;
  /** Signs sessions. At least 32 random characters. */
  BETTER_AUTH_SECRET: string;
  /** Both missing until Google sign-in is set up. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** "0" lets anyone join. Otherwise an account needs an invite code before it can do anything. */
  INVITE_ONLY?: string;
  /** How many messages a day the assistant answers for each member. */
  DAILY_MESSAGES?: string;
  /** For maintenance and the evals. It also opens the data from before accounts existed, until its owner has joined. */
  AUTH_TOKEN: string;
  /** Whose data that is. */
  OWNER_ID: string;
  SURREAL_URL: string;
  SURREAL_NS: string;
  SURREAL_DB: string;
  SURREAL_USER: string;
  SURREAL_PASS: string;
  /** "database" (default) or "root" (local dev against a root-only server). */
  SURREAL_AUTH_LEVEL?: string;
  /** Workers AI models that answer, best first, separated by commas. The next one steps in when one is down. */
  ASSISTANT_MODELS: string;
  /** Models that write small tools, best first. The next one repairs what the first got wrong. */
  TOOL_MODELS?: string;
  /** The model that answers messages with photos. */
  VISION_MODEL: string;
  /** "1" enables the X-Owner, X-Model and X-Params headers (local evals only, never in production). */
  ALLOW_DEV_OVERRIDES?: string;
};
