import { addDays, weekdayIndex } from "./time";

export type When = { date: string; time?: string };

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10 };
const PARTS_OF_DAY: Record<string, string> = { morning: "09:00", noon: "12:00", midday: "12:00", afternoon: "15:00", evening: "18:00", night: "20:00", tonight: "20:00" };

const DAY = "(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)";
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const NTH = "(\\d{1,2})(?:st|nd|rd|th)?";

const pad = (n: number) => String(n).padStart(2, "0");
/** The date, or undefined when the calendar has no such day. */
function dateOf(y: number, m: number, d: number): string | undefined {
  const date = `${y}-${pad(m)}-${pad(d)}`;
  const real = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(real.getTime()) && real.toISOString().slice(0, 10) === date ? date : undefined;
}
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const monthOf = (y: number, m: number) => ({ y: y + Math.floor((m - 1) / 12), m: ((((m - 1) % 12) + 12) % 12) + 1 });

/**
 * Reads a day, with or without a time, the way people write it: "2026-12-31T17:00", "friday", "tomorrow at 5pm", "7 jan".
 * Models are unreliable at working out dates, so the assistant passes on the words and this does the arithmetic.
 * A time on its own belongs to `timeOnlyDay`. Returns undefined for anything it is not sure about.
 */
export function parseWhen(value: unknown, today: string, timeOnlyDay = today): When | undefined {
  if (typeof value !== "string") return undefined;
  // "Tuesday 6 Jan": the date counts, not the weekday, which is where the slip usually is.
  const dated = new RegExp(`^${DAY},? +(?=.*\\d)(?!at |\\d{1,2}(?::\\d{2})? ?[ap]m|\\d{1,2}:)(.+)$`, "i").exec(value.trim());
  if (dated) {
    const rest = parseWhen(dated[2], today, timeOnlyDay);
    if (rest) return rest;
  }
  const exact = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(value.trim());
  if (exact) {
    const date = dateOf(+exact[1], +exact[2], +exact[3]);
    if (!date) return undefined;
    return exact[4] !== undefined && +exact[4] < 24 && +exact[5] < 60 ? { date, time: `${pad(+exact[4])}:${exact[5]}` } : { date };
  }

  let text = value
    .toLowerCase()
    .replace(/t(?=\d{1,2}:\d{2})/g, " ")
    .replace(/[,.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  let time: string | undefined;
  const take = (re: RegExp, read: (m: RegExpExecArray) => string | undefined) => {
    if (time) return;
    const m = re.exec(text);
    const found = m && read(m);
    if (!m || !found) return;
    time = found;
    text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").trim();
  };
  take(/\b(\d{1,2})(?::(\d{2}))? ?([ap]) ?m\b/, (m) => (+m[1] >= 1 && +m[1] <= 12 && +(m[2] ?? 0) < 60 ? `${pad((+m[1] % 12) + (m[3] === "p" ? 12 : 0))}:${m[2] ?? "00"}` : undefined));
  take(/\b(\d{1,2}):(\d{2})\b/, (m) => (+m[1] < 24 && +m[2] < 60 ? `${pad(+m[1])}:${m[2]}` : undefined));
  take(/\b(morning|noon|midday|afternoon|evening|night|tonight)\b/, (m) => PARTS_OF_DAY[m[1]]);

  text = text.replace(/\b(at|on|by|before|the|this|in the|around)\b/g, " ").replace(/\s+/g, " ").trim();
  const date = text ? dayFrom(text, today) : time && timeOnlyDay;
  if (!date) return undefined;
  return time ? { date, time } : { date };
}

function dayFrom(text: string, today: string): string | undefined {
  const [y, m, d] = today.split("-").map(Number);
  const only = (re: string) => new RegExp(`^${re}$`).exec(text);

  if (text === "today") return today;
  if (text === "tomorrow") return addDays(today, 1);
  if (text === "day after tomorrow") return addDays(today, 2);

  let r = only(`(next )?${DAY}`);
  if (r) {
    const index = DAYS.indexOf(r[2].slice(0, 3));
    // Weeks start on Sunday here: "next friday" is the one after this week's, "next monday" the coming one.
    if (r[1]) return addDays(today, 7 - weekdayIndex(today) + index);
    return addDays(today, (index - weekdayIndex(today) + 7) % 7 || 7);
  }

  r = only("in (\\d{1,3}|[a-z]+) (day|week|month)s?");
  if (r) {
    const n = /^\d/.test(r[1]) ? +r[1] : NUMBERS[r[1]];
    if (!n) return undefined;
    if (r[2] !== "month") return addDays(today, r[2] === "week" ? n * 7 : n);
    const to = monthOf(y, m + n);
    return dateOf(to.y, to.m, Math.min(d, daysIn(to.y, to.m)));
  }

  if (text === "next week") return addDays(today, 8 - weekdayIndex(today));
  if (text === "weekend") return addDays(today, (6 - weekdayIndex(today) + 7) % 7);
  if (text === "next month") {
    const to = monthOf(y, m + 1);
    return dateOf(to.y, to.m, 1);
  }
  r = only("end of (next )?month");
  if (r) {
    const to = monthOf(y, m + (r[1] ? 1 : 0));
    return dateOf(to.y, to.m, daysIn(to.y, to.m));
  }

  const named = only(`${NTH} (?:of )?${MONTH}(?: (\\d{4}))?`) ?? swap(only(`${MONTH} ${NTH}(?: (\\d{4}))?`));
  if (named) {
    const month = MONTHS.indexOf(named[2].slice(0, 3)) + 1;
    if (named[3]) return dateOf(+named[3], month, +named[1]);
    const date = dateOf(y, month, +named[1]);
    return date && date >= today ? date : dateOf(y + 1, month, +named[1]);
  }

  r = only(NTH);
  if (r) {
    for (let i = 0; i < 3; i++) {
      const to = monthOf(y, m + i);
      const date = dateOf(to.y, to.m, +r[1]);
      if (date && date >= today) return date;
    }
  }
  return undefined;
}

/** "jan 7 2028" read as "7 jan 2028". */
const swap = (m: RegExpExecArray | null) => m && [m[0], m[2], m[1], m[3]];
