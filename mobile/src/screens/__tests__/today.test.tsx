import { render, screen, fireEvent, waitFor } from "@testing-library/react-native";
import { TodayView } from "../TodayView";

const e = (id: string, title: string, extra: object = {}) => ({ id, owner: "me", kind: "task", title, created_at: "1", updated_at: "1", ...extra });
function fakeApi(over: Record<string, unknown> = {}) {
  return {
    today: jest.fn(async () => ({ date: "2026-12-08", overdue: [e("o1", "Old thing")], today: [e("t1", "Ship beta")], urgent: [e("u1", "Call bank")] })),
    patchEntry: jest.fn(async () => ({})),
    ...over,
  };
}

describe("TodayView", () => {
  it("renders sections from api.today", async () => {
    await render(<TodayView api={fakeApi() as never} onOpen={jest.fn()} />);
    await waitFor(() => expect(screen.getByText("Ship beta")).toBeTruthy());
    expect(screen.getByText("Overdue")).toBeTruthy();
    expect(screen.getByText("Old thing")).toBeTruthy();
    expect(screen.getByText("Urgent")).toBeTruthy();
    expect(screen.getByText("Call bank")).toBeTruthy();
  });

  it("checking a row calls patchEntry done and removes it", async () => {
    const api = fakeApi();
    await render(<TodayView api={api as never} onOpen={jest.fn()} />);
    await waitFor(() => expect(screen.getByText("Ship beta")).toBeTruthy());
    await fireEvent.press(screen.getByLabelText("Complete Ship beta"));
    expect(api.patchEntry).toHaveBeenCalledWith("t1", { status: "done" });
    await waitFor(() => expect(screen.queryByText("Ship beta")).toBeNull());
  });

  it("on patch error the row comes back", async () => {
    const api = fakeApi({ patchEntry: jest.fn(async () => Promise.reject(new Error("x"))) });
    await render(<TodayView api={api as never} onOpen={jest.fn()} />);
    await waitFor(() => expect(screen.getByText("Ship beta")).toBeTruthy());
    await fireEvent.press(screen.getByLabelText("Complete Ship beta"));
    await waitFor(() => expect(screen.getByText("Ship beta")).toBeTruthy());
  });

  it("tapping a row opens it", async () => {
    const onOpen = jest.fn();
    await render(<TodayView api={fakeApi() as never} onOpen={onOpen} />);
    await waitFor(() => expect(screen.getByText("Ship beta")).toBeTruthy());
    await fireEvent.press(screen.getByText("Ship beta"));
    expect(onOpen).toHaveBeenCalledWith("t1");
  });
});

describe("TodayView refresh", () => {
  it("reloads when reloadSignal changes (tab focus)", async () => {
    const api = fakeApi();
    const { rerender } = await render(<TodayView api={api as never} onOpen={jest.fn()} reloadSignal={1} />);
    await waitFor(() => expect(api.today).toHaveBeenCalledTimes(1));
    await rerender(<TodayView api={api as never} onOpen={jest.fn()} reloadSignal={2} />);
    await waitFor(() => expect(api.today).toHaveBeenCalledTimes(2));
  });
});
