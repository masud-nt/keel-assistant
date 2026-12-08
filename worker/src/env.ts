export type Env = {
  AI: Ai;
  AUTH_TOKEN: string;
  OWNER_ID: string;
  SURREAL_URL: string;
  SURREAL_NS: string;
  SURREAL_DB: string;
  SURREAL_USER: string;
  SURREAL_PASS: string;
  /** "database" (default) or "root" (local dev against a root-only server). */
  SURREAL_AUTH_LEVEL?: string;
};
