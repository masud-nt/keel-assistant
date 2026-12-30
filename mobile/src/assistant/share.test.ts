import type { ResolvedSharePayload } from "expo-sharing";
import { takeShared } from "./share";
import { MAX_TEXT, useCompose } from "./compose";

/** Clearing what was shared also deletes the phone's copies of the files. */
let mockCleared = false;
const mockRead = async <T,>(x: T) => (mockCleared ? Promise.reject(new Error("Loading bitmap failed")) : x);
jest.mock("../media/photos", () => ({ keepPhoto: (p: { uri: string; width: number; height: number }) => mockRead({ ...p, uri: `kept:${p.uri}`, thumb: `thumb:${p.uri}` }) }));

const share = (...of: Array<Partial<ResolvedSharePayload>>) => {
  const said: string[] = [];
  const cleared = jest.fn(() => void (mockCleared = true));
  return { said, cleared, run: () => takeShared({ read: async () => of as ResolvedSharePayload[], clear: cleared, sizeOf: () => mockRead({ width: 1200, height: 900 }), say: (t) => said.push(t) }) };
};
beforeEach(() => {
  mockCleared = false;
  useCompose.setState({ text: "", photos: [], preparing: 0, focusId: undefined });
});

it("puts shared words and links into the message being written, once", async () => {
  useCompose.setState({ text: "Look at this later" });
  const s = share({ shareType: "text", value: "Great offer on hosting" }, { shareType: "url", value: "https://example.com/offer" });
  await s.run();
  expect(useCompose.getState().text).toBe("Look at this later\nGreat offer on hosting\nhttps://example.com/offer");
  expect(s.cleared).toHaveBeenCalledTimes(1);
});
it("adds shared pictures as photos", async () => {
  const s = share({ shareType: "image", value: "content://x/1", contentUri: "file:///cache/1.jpg", contentType: "image" });
  await s.run();
  expect(useCompose.getState().photos).toEqual([{ uri: "kept:file:///cache/1.jpg", thumb: "thumb:file:///cache/1.jpg", width: 1200, height: 900 }]);
  expect(s.cleared).toHaveBeenCalledTimes(1);
});
it("doesn't offer something again that couldn't be read", async () => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
  const s = share({ shareType: "image", value: "content://x/1", contentUri: "file:///cache/1.jpg", contentType: "image" });
  mockCleared = true;
  await s.run();
  expect(s.said).toEqual(["That couldn't be added"]);
  expect(s.cleared).toHaveBeenCalledTimes(1);
});
it("says so when there is nothing in it that Keel can keep", async () => {
  const s = share({ shareType: "file", value: "content://x/2", contentUri: "file:///cache/2.pdf", contentType: "file" });
  await s.run();
  expect(useCompose.getState()).toMatchObject({ text: "", photos: [] });
  expect(s.said).toEqual(["Keel can take text and pictures, not this kind of file"]);
});
it("keeps as much of a long text as one message can hold, and says so", async () => {
  const s = share({ shareType: "text", value: `${"word ".repeat(3000)}` });
  await s.run();
  expect(useCompose.getState().text).toHaveLength(MAX_TEXT);
  expect(s.said).toEqual(["That was too long, so only the start is kept"]);
});
