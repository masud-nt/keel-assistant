import { AppState } from "react-native";
import { createData } from "../data/data";
import { memoryStorage, type LocalPhoto } from "../data/storage";
import { runLeave } from "../core/leave";
import { followDraft, setText, takeCompose, useCompose } from "./compose";

jest.mock("../media/photos", () => ({}));

const photo: LocalPhoto = { uri: "file://a.jpg", thumb: "file://a-small.jpg", width: 10, height: 10 };
const start = (storage = memoryStorage()) => {
  const data = createData({ storage, sync: () => Promise.reject(new Error("offline")), now: () => new Date(), newId: () => "n", schedule: () => {} });
  return { storage, stop: followDraft(data) };
};
const leaveTheApp = () => {
  AppState.currentState = "background";
  for (const [, heard] of (AppState.addEventListener as jest.Mock).mock.calls) heard("background");
};
beforeEach(() => {
  (AppState.addEventListener as jest.Mock).mockClear();
  AppState.currentState = "active";
  runLeave();
});

it("what was being written is there again after Android has ended the app", () => {
  const { storage, stop } = start();
  setText("Call the landlord about");
  useCompose.setState({ photos: [photo] });
  leaveTheApp();
  stop();
  runLeave();
  expect(useCompose.getState().text).toBe("");
  start(storage).stop();
  expect(useCompose.getState()).toMatchObject({ text: "Call the landlord about", photos: [photo] });
});
it("what was sent doesn't come back", () => {
  const { storage, stop } = start();
  setText("Call the landlord");
  leaveTheApp();
  takeCompose();
  leaveTheApp();
  stop();
  runLeave();
  start(storage).stop();
  expect(useCompose.getState()).toMatchObject({ text: "", photos: [] });
});
it("signing out doesn't touch what is kept for the one who comes back", () => {
  const { storage, stop } = start();
  setText("private thought");
  leaveTheApp();
  stop();
  runLeave();
  leaveTheApp();
  expect(storage.load().draft).toEqual({ text: "private thought", photos: [] });
});
