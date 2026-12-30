import { describe, it, expect } from "vitest";
import { parseWhen } from "../src/index";

const TODAY = "2026-12-30"; // a Wednesday
const when = (s: unknown, today = TODAY) => {
  const w = parseWhen(s, today);
  return w && (w.time ? `${w.date} ${w.time}` : w.date);
};

describe("parseWhen", () => {
  it("reads exact dates", () => {
    expect(when("2026-12-31")).toBe("2026-12-31");
    expect(when("2026-12-31T17:00")).toBe("2026-12-31 17:00");
    expect(when("2026-12-31T17:00:00+06:00")).toBe("2026-12-31 17:00");
    expect(when("2026-02-30")).toBeUndefined();
    expect(when("2026-12-31T27:00")).toBe("2026-12-31");
  });
  it("reads the words people use for days", () => {
    const cases: Record<string, string> = {
      today: "2026-12-30", Tomorrow: "2026-12-31", "day after tomorrow": "2027-01-01", "the day after tomorrow": "2027-01-01",
      friday: "2027-01-01", Mon: "2027-01-04", "by monday": "2027-01-04", "this saturday": "2027-01-02",
      // Said on a Wednesday, "wednesday" is the next one. Today would be "today".
      wednesday: "2027-01-06",
      "next monday": "2027-01-04", "next friday": "2027-01-08", "next sunday": "2027-01-03", "next wednesday": "2027-01-06",
      "in 3 days": "2027-01-02", "in two weeks": "2027-01-13", "in a week": "2027-01-06", "in 1 month": "2027-01-30",
      "next week": "2027-01-04", "next month": "2027-01-01", "this weekend": "2027-01-02", "end of the month": "2026-12-31", "end of next month": "2027-01-31",
    };
    for (const [s, day] of Object.entries(cases)) expect(when(s), s).toBe(day);
  });
  it("reads dates without a year as the next one", () => {
    const cases: Record<string, string> = { "7 jan": "2027-01-07", "January 7": "2027-01-07", "7th January 2028": "2028-01-07", "jan 7, 2028": "2028-01-07", "31 dec": "2026-12-31", "5 dec": "2027-12-05", "the 7th": "2027-01-07", "31st": "2026-12-31", "30": "2026-12-30", "31 feb": "" };
    for (const [s, day] of Object.entries(cases)) expect(when(s) ?? "", s).toBe(day);
  });
  it("reads times with or without a day", () => {
    const cases: Record<string, string> = {
      "friday 17:00": "2027-01-01 17:00", "fridayT17:00": "2027-01-01 17:00", "tomorrow at 5pm": "2026-12-31 17:00", "today 9:30 am": "2026-12-30 09:30", "12am today": "2026-12-30 00:00", "12 pm": "2026-12-30 12:00",
      "16:00": "2026-12-30 16:00", "tomorrow morning": "2026-12-31 09:00", tonight: "2026-12-30 20:00", "friday evening": "2027-01-01 18:00", "7 jan 14:00": "2027-01-07 14:00", "monday noon": "2027-01-04 12:00",
    };
    for (const [s, t] of Object.entries(cases)) expect(when(s), s).toBe(t);
  });
  it("believes the date over the weekday when both are given", () => {
    expect(when("Tuesday 06 Jan")).toBe("2027-01-06");
    expect(when("fri, 8 jan 14:00")).toBe("2027-01-08 14:00");
    expect(when("Friday 2027-01-08")).toBe("2027-01-08");
  });
  it("puts a time on its own on the day it belongs to", () => {
    expect(parseWhen("15:00", TODAY, "2027-01-04")).toEqual({ date: "2027-01-04", time: "15:00" });
    expect(parseWhen("tomorrow 15:00", TODAY, "2027-01-04")).toEqual({ date: "2026-12-31", time: "15:00" });
  });
  it("gives up on what it does not know, rather than guess", () => {
    for (const s of ["soon", "asap", "after the launch", "someday", "", null, 5, "mondays are bad", "q1"]) expect(when(s), String(s)).toBeUndefined();
  });
  it("crosses months, leap days and years", () => {
    expect(when("in 3 days", "2028-02-27")).toBe("2028-03-01");
    expect(when("the 31st", "2027-02-10")).toBe("2027-03-31");
    expect(when("in 1 month", "2027-01-31")).toBe("2027-02-28");
    expect(when("tomorrow", "2026-12-31")).toBe("2027-01-01");
  });
});
