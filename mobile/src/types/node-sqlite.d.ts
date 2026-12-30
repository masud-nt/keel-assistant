/** The part of Node's SQLite that tests use. Node's full types would clash with React Native's. */
declare module "node:sqlite" {
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): { run(...params: string[]): { lastInsertRowid: number | bigint }; all(): unknown[] };
  }
}
