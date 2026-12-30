export const IMAGE_MIMES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export function newMediaKey(owner: string, mime: string, now: Date, uuid: string): string {
  const ext = IMAGE_MIMES[mime] ?? "bin";
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${owner}/${yyyy}/${mm}/${uuid}.${ext}`;
}

export function thumbKeyFor(key: string): string {
  return `${key}.thumb.jpg`;
}

/** True only for well-formed keys inside the owner's prefix (no traversal). */
export function ownsKey(owner: string, key: string): boolean {
  if (!key.startsWith(`${owner}/`)) return false;
  return key.split("/").every((seg) => seg.length > 0 && seg !== "." && seg !== "..");
}

/** Removes every file someone has stored. */
export async function eraseFiles(media: R2Bucket, owner: string): Promise<void> {
  for (;;) {
    // Always the first page: what it listed is gone when it comes round again.
    const { objects, truncated } = await media.list({ prefix: `${owner}/` });
    if (objects.length) await media.delete(objects.map((o) => o.key));
    if (!truncated) return;
  }
}
