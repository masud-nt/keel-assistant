import type { MiddlewareHandler } from "hono";
import type { Env } from "../env";

/** Constant-time string comparison (length leak only). */
export function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

export const bearerAuth: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const header = c.req.header("Authorization") ?? "";
  const m = /^Bearer (.+)$/.exec(header);
  if (!m || !c.env.AUTH_TOKEN || !safeEqual(m[1], c.env.AUTH_TOKEN)) {
    return c.json({ error: "unauthorized" }, 401);
  }
  await next();
};
