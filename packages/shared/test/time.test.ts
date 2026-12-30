import { describe, it, expect } from "vitest";
import { addDays, dayDiff, localNow, upcomingDays, weekdayOf, zoneFor } from "../src/index";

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
  it("lists the days after today", () => {
    expect(upcomingDays("2026-12-08", 2)).toEqual(["Wednesday 2026-12-09", "Thursday 2026-12-10"]);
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
