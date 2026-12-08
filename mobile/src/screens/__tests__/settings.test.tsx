import { render, screen, fireEvent, waitFor } from "@testing-library/react-native";
import { SettingsView } from "../SettingsView";
import { ApiError } from "../../api/client";

function fakeApi(over: Record<string, unknown> = {}) {
  return {
    getSettings: jest.fn(async () => ({ tz: "UTC" })),
    putSettings: jest.fn(async (p: object) => ({ tz: "UTC", ...p })),
    ...over,
  };
}

describe("SettingsView", () => {
  it("Test connection shows Connected", async () => {
    const api = fakeApi();
    await render(<SettingsView initial={{ baseUrl: "http://x", token: "t" }} makeApi={() => api as never} onSave={jest.fn()} />);
    await fireEvent.press(screen.getByText("Test connection"));
    await waitFor(() => expect(screen.getByText("Connected")).toBeTruthy());
  });

  it("401 shows Check your token; network shows Can't reach server", async () => {
    const api401 = fakeApi({ getSettings: jest.fn(async () => Promise.reject(new ApiError(401, "unauthorized"))) });
    const { unmount } = await render(<SettingsView initial={{ baseUrl: "http://x", token: "bad" }} makeApi={() => api401 as never} onSave={jest.fn()} />);
    await fireEvent.press(screen.getByText("Test connection"));
    await waitFor(() => expect(screen.getByText("Check your token")).toBeTruthy());
    await unmount();
    const apiNet = fakeApi({ getSettings: jest.fn(async () => Promise.reject(new ApiError(0, "network"))) });
    await render(<SettingsView initial={{ baseUrl: "http://x", token: "t" }} makeApi={() => apiNet as never} onSave={jest.fn()} />);
    await fireEvent.press(screen.getByText("Test connection"));
    await waitFor(() => expect(screen.getByText("Can't reach server")).toBeTruthy());
  });

  it("saving connection calls onSave; saving tz calls putSettings", async () => {
    const api = fakeApi();
    const onSave = jest.fn(async () => {});
    await render(<SettingsView initial={{ baseUrl: "http://x", token: "t" }} makeApi={() => api as never} onSave={onSave} />);
    await fireEvent.press(screen.getByText("Save connection"));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ baseUrl: "http://x", token: "t" }));
    await waitFor(() => expect(screen.getByDisplayValue("UTC")).toBeTruthy());
    await fireEvent.changeText(screen.getByDisplayValue("UTC"), "Asia/Dhaka");
    await fireEvent.press(screen.getByText("Save preferences"));
    await waitFor(() => expect(api.putSettings).toHaveBeenCalledWith(expect.objectContaining({ tz: "Asia/Dhaka" })));
  });

  it("with no initial config shows empty fields and no crash", async () => {
    await render(<SettingsView initial={null} makeApi={() => fakeApi() as never} onSave={jest.fn()} />);
    expect(screen.getByPlaceholderText("https://…workers.dev")).toBeTruthy();
  });
});
