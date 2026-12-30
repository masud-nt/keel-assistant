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
  it("knows the hour people mean when they leave out am and pm", () => {
    const cases: Record<string, string> = {
      "tonight at 9": "2026-12-30 21:00", "tonight 21:00": "2026-12-30 21:00", "tonight 9:30": "2026-12-30 21:30", "9 tonight": "2026-12-30 21:00", "9pm tonight": "2026-12-30 21:00",
      "this evening": "2026-12-30 18:00", "this evening at 7": "2026-12-30 19:00", "this afternoon": "2026-12-30 15:00",
      "tomorrow at 9": "2026-12-31 09:00", "tomorrow at 5": "2026-12-31 17:00", "tomorrow 9": "2026-12-31 09:00", "tomorrow at 9 o'clock": "2026-12-31 09:00", "tomorrow at 9.30": "2026-12-31 09:30",
      "tomorrow morning 09:00": "2026-12-31 09:00", "tomorrow morning at 6": "2026-12-31 06:00", "tomorrow in the morning": "2026-12-31 09:00", "friday afternoon at 3": "2027-01-01 15:00", "friday evening 7": "2027-01-01 19:00", "saturday night at 11": "2027-01-02 23:00",
      "monday at 12": "2027-01-04 12:00", "friday around 3": "2027-01-01 15:00", "at 15": "2026-12-30 15:00", "the 12th at 10": "2027-01-12 10:00", "friday the 1st at 10": "2027-01-01 10:00",
      "friday end of day": "2027-01-01 18:00", "eod": "2026-12-30 18:00", "midnight": "2026-12-30 23:59", "tonight at midnight": "2026-12-30 23:59", "tonight at 1": "2026-12-31 01:00",
      "by 9 jan": "2027-01-09", "jan 7 evening": "2027-01-07 18:00", "by the 9th": "2027-01-09",
    };
    for (const [s, t] of Object.entries(cases)) expect(when(s), s).toBe(t);
    const spoken: Record<string, string> = {
      "half past nine tomorrow": "2026-12-31 09:30", "quarter past 9 tomorrow": "2026-12-31 09:15", "quarter to 5 on friday": "2027-01-01 16:45", "tomorrow at five": "2026-12-31 17:00", "tomorrow 5:30": "2026-12-31 17:30", "tomorrow 05:30": "2026-12-31 05:30",
      "tomorrow after lunch": "2026-12-31 14:00", "after work": "2026-12-30 18:00", "every day at 8": "2026-12-30 08:00", "every monday at 9": "2027-01-04 09:00",
      // The start of a stretch of time.
      "tomorrow 14:00-15:00": "2026-12-31 14:00", "friday 2pm - 3pm": "2027-01-01 14:00", "10 to 12 tomorrow": "2026-12-31 10:00", "tomorrow 3-4pm": "2026-12-31 15:00", "tomorrow 11am to 1pm": "2026-12-31 11:00", "from 3 to 4 tomorrow": "2026-12-31 15:00", "7-8 jan": "2027-01-07", "7th to 9th of january": "2027-01-07",
      // A weekday with a number is a date only if the two belong together.
      "friday 5": "2027-01-01 17:00", "tuesday 5": "2027-01-05",
    };
    for (const [s, t] of Object.entries(spoken)) expect(when(s), s).toBe(t);
    // Never the 31st of the month.
    expect(when("at 31")).toBeUndefined();
  });
  it("takes the next one of the two when the hour is today's", () => {
    const at = (clock: string, s: string) => when(s, `${TODAY} ${clock}`);
    expect([at("08:00", "at 9"), at("11:00", "at 9"), at("11:00", "today at 3"), at("22:00", "at 9"), at("11:00", "tomorrow at 9")]).toEqual(["2026-12-30 09:00", "2026-12-30 21:00", "2026-12-30 15:00", "2026-12-30 09:00", "2026-12-31 09:00"]);
    // Someone who says am, or writes the clock out, has said which one.
    expect([at("11:00", "at 9am"), at("11:00", "today 09:00")]).toEqual(["2026-12-30 09:00", "2026-12-30 09:00"]);
  });
  it("counts minutes and hours from now", () => {
    const cases: Record<string, string> = {
      "in 30 minutes": "2026-12-30 23:15", "in 2 hours": "2026-12-31 00:45", "in an hour": "2026-12-30 23:45", "in half an hour": "2026-12-30 23:15", "in an hour and a half": "2026-12-31 00:15",
      "in 1.5 hours": "2026-12-31 00:15", "in a couple of hours": "2026-12-31 00:45", "in 10 min": "2026-12-30 22:55", "2 hours from now": "2026-12-31 00:45", "in fifteen minutes": "2026-12-30 23:00",
    };
    for (const [s, t] of Object.entries(cases)) expect(when(s, `${TODAY} 22:45`), s).toBe(t);
    // Without knowing the time there is nothing to count from.
    expect(when("in 2 hours")).toBeUndefined();
  });
  it("reads a few more ways to say a day", () => {
    const cases: Record<string, string> = { "in a couple of days": "2027-01-01", "in a few days": "2027-01-02", "3 days from now": "2027-01-02", "later today": "2026-12-30", "monday next week": "2027-01-04", "end of the week": "2027-01-01", "in a year": "2027-12-30", "early next week": "2027-01-04", "coming friday": "2027-01-01", now: "2026-12-30", "next year": "2027-01-01", "31/12": "2026-12-31", "1/31/2027": "2027-01-31" };
    for (const [s, day] of Object.entries(cases)) expect(when(s), s).toBe(day);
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
    for (const s of ["soon", "asap", "after the launch", "someday", "", null, 5, "mondays are bad", "q1", "later", "15 minutes before", "friday or saturday", "at the meeting", "5/1"]) expect(when(s), String(s)).toBeUndefined();
  });
  it("crosses months, leap days and years", () => {
    expect(when("in 3 days", "2028-02-27")).toBe("2028-03-01");
    expect(when("the 31st", "2027-02-10")).toBe("2027-03-31");
    expect(when("in 1 month", "2027-01-31")).toBe("2027-02-28");
    expect(when("tomorrow", "2026-12-31")).toBe("2027-01-01");
  });
});
