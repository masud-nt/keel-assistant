import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// Better Auth's own settings. By itself it would use a version written in JavaScript here, which is many times slower.
const [N, R, P, LENGTH] = [16384, 16, 1, 64];

const derive = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, LENGTH, { N, r: R, p: P, maxmem: 256 * N * R }, (e, key) => (e ? reject(e) : resolve(key)));
  });

/** "salt:key", both in hex, the way Better Auth writes it. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await derive(password, salt)).toString("hex")}`;
}

export async function verifyPassword({ hash, password }: { hash: string; password: string }): Promise<boolean> {
  const [salt, key = ""] = hash.split(":");
  const expected = Buffer.from(key, "hex");
  if (!salt || expected.length !== LENGTH) return false;
  const actual = await derive(password, salt);
  return timingSafeEqual(actual, expected);
}
