export type Env = {
  AI: Ai;
  MEDIA: R2Bucket;
  AUTH_TOKEN: string;
  OWNER_ID: string;
  SURREAL_URL: string;
  SURREAL_NS: string;
  SURREAL_DB: string;
  SURREAL_USER: string;
  SURREAL_PASS: string;
  /** "database" (default) or "root" (local dev against a root-only server). */
  SURREAL_AUTH_LEVEL?: string;
  /** Workers AI model id for the assistant loop. */
  ASSISTANT_MODEL?: string;
  /** "1" enables X-Owner / X-Model / X-Now headers (local eval only — never set in production). */
  ALLOW_DEV_OVERRIDES?: string;
};
