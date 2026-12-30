import { DurableObject } from "cloudflare:workers";
import { hashPassword, verifyPassword } from "./password";

/**
 * Hashing a password is slow on purpose: about 50 ms of computing, where a request to a Worker on the free plan gets 10.
 * A request to a Durable Object gets 30 seconds, on the free plan too. This one keeps nothing.
 */
export class Hasher extends DurableObject {
  hash(password: string): Promise<string> {
    return hashPassword(password);
  }
  verify(hash: string, password: string): Promise<boolean> {
    return verifyPassword({ hash, password });
  }
}
