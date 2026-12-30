import { Directory, File } from "expo-file-system";
import { defaultDatabaseDirectory, deleteDatabaseSync } from "expo-sqlite";

const folder = () => new Directory(`file://${defaultDatabaseDirectory}`);

/** Everything the phone has of one person. */
export const fileOf = (userId: string) => `keel-${userId}.db`;
export const hasData = (userId: string): boolean => new File(folder(), fileOf(userId)).exists;
/** Lies next to a database whose owner has signed out, until it can be deleted. */
const LEFT = ".left";
const mark = (userId: string) => new File(folder(), fileOf(userId) + LEFT);

/** Someone has signed in, so what is still here of them is theirs again. */
export function claim(userId: string): void {
  try {
    if (mark(userId).exists) mark(userId).delete();
  } catch (e) {
    console.warn("mark not removed", e instanceof Error ? e.message : e);
  }
}

/** Deletes what this phone has of someone who signs out. */
export function removeAll(userId: string): void {
  try {
    deleteDatabaseSync(fileOf(userId));
  } catch (e) {
    console.warn("data not deleted yet", e instanceof Error ? e.message : e);
    mark(userId).create({ overwrite: true });
  }
}

/**
 * Deletes what couldn't be deleted when someone signed out. Never anything else: Android can lose the key to a session by
 * itself, and then the changes that haven't been sent exist only here.
 */
export function tidyFiles(): void {
  try {
    const files = folder().list().filter((f) => f instanceof File);
    const left = files.filter((f) => f.name.endsWith(LEFT)).map((f) => f.name.slice(0, -LEFT.length));
    for (const f of files) if (left.some((name) => f.name.startsWith(name))) f.delete();
  } catch {
    // The folder doesn't exist before the first database.
  }
}
