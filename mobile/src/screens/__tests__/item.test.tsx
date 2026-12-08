import { render, screen, fireEvent, waitFor } from "@testing-library/react-native";
import { ItemView } from "../ItemView";
import { toLocalInput, fromLocalInput } from "../../util/dates";

const detail = {
  entry: { id: "t1", owner: "me", kind: "task", title: "Checkout page", body: "v2", status: "open", created_at: "1", updated_at: "1" },
  links: [{ id: "l1", relation: "part_of", direction: "out", other: { id: "p1", kind: "project", title: "C" } }],
  images: [{ id: "i1", title: "Sketch", file: { key: "me/2026/12/a.jpg", thumb_key: "me/2026/12/a.jpg.thumb.jpg", mime: "image/jpeg" } }],
};
function fakeApi() {
  return {
    entry: jest.fn(async () => detail),
    patchEntry: jest.fn(async () => detail.entry),
    fileUrl: (k: string) => `http://x/files/${k}`,
    authHeaders: () => ({ Authorization: "Bearer t" }),
  };
}

describe("ItemView", () => {
  it("shows links and images", async () => {
    await render(<ItemView api={fakeApi() as never} id="t1" onOpen={jest.fn()} />);
    await waitFor(() => expect(screen.getByDisplayValue("Checkout page")).toBeTruthy());
    expect(screen.getByText("part of → C")).toBeTruthy();
    expect(screen.getByLabelText("Photo Sketch")).toBeTruthy();
  });

  it("Save sends changed fields only", async () => {
    const api = fakeApi();
    await render(<ItemView api={api as never} id="t1" onOpen={jest.fn()} />);
    await waitFor(() => expect(screen.getByDisplayValue("Checkout page")).toBeTruthy());
    await fireEvent.changeText(screen.getByDisplayValue("Checkout page"), "Checkout page v3");
    await fireEvent.press(screen.getByText("done"));
    await fireEvent.press(screen.getByText("Save"));
    expect(api.patchEntry).toHaveBeenCalledWith("t1", { title: "Checkout page v3", status: "done" });
  });
});

describe("local date input", () => {
  it("round-trips through ISO with the device offset", () => {
    const iso = fromLocalInput("2026-12-10 15:00");
    expect(iso).toMatch(/^2026-12-10T15:00:00[+-]\d{2}:\d{2}$/);
    expect(toLocalInput(iso!)).toBe("2026-12-10 15:00");
    expect(fromLocalInput("next friday")).toBeNull();
    expect(fromLocalInput("")).toBeNull();
  });
});
