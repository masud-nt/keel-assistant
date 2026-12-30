import { claim, hasData, removeAll, tidyFiles } from "./files";

// The phone's folder for databases, and the ones that are still open.
const mockFiles = new Set<string>();
const mockOpen = new Set<string>();
jest.mock("expo-file-system", () => {
  class File {
    name: string;
    constructor(_dir: unknown, name: string) {
      this.name = name;
    }
    get exists() {
      return mockFiles.has(this.name);
    }
    create() {
      mockFiles.add(this.name);
    }
    delete() {
      if (!mockFiles.delete(this.name)) throw new Error("no such file");
    }
  }
  return { File, Directory: class { list = () => [...mockFiles].map((name) => new File(undefined, name)); } };
});
jest.mock("expo-sqlite", () => ({
  defaultDatabaseDirectory: "/databases",
  deleteDatabaseSync(name: string) {
    if (mockOpen.has(name)) throw new Error("database is open");
    mockFiles.delete(name);
  },
}));

beforeEach(() => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
  mockOpen.clear();
  mockFiles.clear();
  for (const f of ["keel-ann.db", "keel-ann.db-wal", "keel-rafi.db", "other.db"]) mockFiles.add(f);
});

it("never deletes the things of someone who hasn't signed out", () => {
  tidyFiles();
  expect([...mockFiles]).toEqual(["keel-ann.db", "keel-ann.db-wal", "keel-rafi.db", "other.db"]);
});
it("deletes what couldn't be deleted at sign-out the next time Keel starts", () => {
  mockOpen.add("keel-ann.db");
  removeAll("ann");
  expect(mockFiles.has("keel-ann.db")).toBe(true);
  tidyFiles();
  expect([...mockFiles]).toEqual(["keel-rafi.db", "other.db"]);
});
it("leaves them alone when the same person has come back meanwhile", () => {
  mockOpen.add("keel-ann.db");
  removeAll("ann");
  claim("ann");
  tidyFiles();
  expect([...mockFiles]).toEqual(["keel-ann.db", "keel-ann.db-wal", "keel-rafi.db", "other.db"]);
});
it("knows whose things are on this phone", () => {
  expect([hasData("ann"), hasData("mia")]).toEqual([true, false]);
});
