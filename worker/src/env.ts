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
  /** Workers AI models that answer, best first, separated by commas. The next one steps in when one is down. */
  ASSISTANT_MODELS: string;
  /** The model that answers messages with photos. */
  VISION_MODEL: string;
  /** "1" enables the X-Owner, X-Model and X-Params headers (local evals only, never in production). */
  ALLOW_DEV_OVERRIDES?: string;
};
