import { describe, it, expect, vi } from "vitest";
import { addDays, dayDiff, localNow, weekdayOf, zoneFor } from "../src/index";

const dhaka = zoneFor("Asia/Dhaka");

describe("zoneFor", () => {
  it("turns a local wall-clock time into an ISO instant with the zone's offset", () => {
    expect(dhaka.toIso("2026-12-11", "17:00")).toBe("2026-12-11T17:00:00+06:00");
  });
  it("handles daylight saving on both sides of the change", () => {
    const ny = zoneFor("America/New_York");
    expect(ny.toIso("2026-01-15", "09:00")).toBe("2026-01-15T09:00:00-05:00");
    expect(ny.toIso("2026-07-15", "09:00")).toBe("2026-07-15T09:00:00-04:00");
  });
  it("reads an instant back as the local day and time", () => {
    expect(dhaka.toLocal("2026-12-08T17:30:00Z")).toEqual({ date: "2026-12-08", time: "23:30" });
    expect(dhaka.toLocal("2026-12-08T18:30:00Z")).toEqual({ date: "2026-12-09", time: "00:30" });
  });
  it("knows the offset at every quarter hour, also where clocks change by half an hour or for a single month", () => {
    const [HOUR, YEAR] = [3_600_000, Date.UTC(2026, 0, 1)];
    for (const tz of ["America/New_York", "Europe/London", "Australia/Lord_Howe", "Africa/Casablanca", "America/St_Johns"]) {
      const text = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" });
      const really = (ms: number) => {
        const [, sign, h, m] = /GMT(?:([+-])(\d\d):(\d\d))?/.exec(text.format(ms))!;
        return sign ? (sign === "-" ? -1 : 1) * (+h * 60 + +m) : 0;
      };
      const zone = zoneFor(tz);
      let changes = 0;
      for (let day = YEAR; day < YEAR + 365 * 24 * HOUR; day += 24 * HOUR) {
        const step = really(day) === really(day + 24 * HOUR) ? 6 * HOUR : HOUR / 4;
        if (step < HOUR) changes++;
        for (let at = day; at < day + 24 * HOUR; at += step) if (zone.offsetAt(at + 1) !== really(at + 1)) expect([tz, new Date(at).toISOString(), zone.offsetAt(at + 1)]).toEqual([tz, new Date(at).toISOString(), really(at + 1)]);
      }
      expect(changes).toBeGreaterThanOrEqual(2);
    }
  });
  it("asks the phone for an offset about once per day, not once per moment", () => {
    const asked = vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts");
    const zone = zoneFor("Asia/Kathmandu");
    for (let i = 0; i < 5000; i++) zone.toLocal(Date.UTC(2026, 0, 1) + i * 5_000_000);
    expect(asked.mock.calls.length).toBeLessThan(300);
    asked.mockRestore();
  });
});

describe("day maths", () => {
  it("adds days across a month and year end", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });
  it("counts whole days between two days", () => {
    expect(dayDiff("2026-12-30", "2027-01-02")).toBe(3);
    expect(dayDiff("2027-01-02", "2026-12-30")).toBe(-3);
  });
  it("names the weekday", () => {
    expect(weekdayOf("2026-12-30")).toBe("Wednesday");
  });
  it("gives the wall clock in a zone", () => {
    expect(localNow("Asia/Dhaka", new Date("2026-12-08T17:30:00Z"))).toEqual({
      iso: "2026-12-08T23:30:00+06:00",
      weekday: "Tuesday",
      date: "2026-12-08",
      time: "23:30",
    });
  });
});
