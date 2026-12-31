import { addDays, weekdayIndex } from "./time";

export type When = { date: string; time?: string };

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30,
  half: 0.5, "half a": 0.5, "half an": 0.5, "a couple": 2, "a couple of": 2, "a few": 3,
};
const PARTS_OF_DAY: Record<string, string> = { morning: "09:00", noon: "12:00", midday: "12:00", afternoon: "15:00", eod: "18:00", evening: "18:00", night: "20:00", tonight: "20:00", midnight: "23:59" };
/** The parts of a day whose hours are counted from noon. */
const LATE = new Set(["afternoon", "evening", "night", "tonight"]);

const DAY = "(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)";
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const NTH = "(\\d{1,2})(?:st|nd|rd|th)?";
const MANY = "(\\d{1,3}(?:\\.\\d+)?|half an?|a couple(?: of)?|a few|[a-z]+)";

const DATED = new RegExp(`^${DAY},? +(?=(?:the )?\\d{1,2}(?:st|nd|rd|th)|\\d{1,2} (?:of )?${MONTH}|${MONTH} \\d|\\d{4}-\\d{2}-\\d{2})`, "i");
const FROM_NOW = new RegExp(`^(?:in |after |within )?(?:about |around )?${MANY}( and a half)? ?(m|mins?|minutes?|h|hrs?|hours?)( and a half)?(?: from now| later)?$`);
const PART = /\b(this |in the |at )?(morning|noon|midday|afternoon|eod|evening|night|tonight|midnight)\b/g;
const RANGE = /\b(\d{1,2})((?::\d{2})?) ?([ap]m)?(?: ?[-\u2013] ?| to | until | till )(\d{1,2})(?::\d{2})?(?: ?([ap]m))?\b/;
const DAYS_OF_MONTH = new RegExp(`\\b${NTH}(?: ?[-\\u2013] ?| to )${NTH} (?=(?:of )?${MONTH})`);
const HOUR = new RegExp(`\\b(?:at|by|before|around|about|until|till|from) (\\d{1,2})(?: ?o'?clock)?\\b(?! ?(?:of\\b|${MONTH}))`);

/** "Before friday" is thursday at the latest. "Before the end of the month" already is a last day. */
const BEFORE = /^(?:any ?time |some ?time )?before (?!(?:the )?end\b)(.+)$/i;

/** Whether the words name a time on the clock. "Tomorrow morning" doesn't. */
export const namesTime = (text: string, now: string): boolean => !!parseWhen(text.toLowerCase().replace(PART, " "), now)?.time;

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
 * Reads a day, with or without a time, the way people write it: "2026-12-31T17:00", "friday", "tomorrow at 5pm", "7 jan",
 * "tonight at 9", "in 2 hours". Models are unreliable at working out dates, so the assistant passes on the words and this
 * does the arithmetic. Returns undefined for anything it is not sure about.
 *
 * `now` is the local day, with the clock when it is known: "2026-12-30 11:05".
 * A time on its own belongs to `timeOnlyDay`.
 */
export function parseWhen(value: unknown, now: string, timeOnlyDay?: string): When | undefined {
  if (typeof value !== "string") return undefined;
  const limit = BEFORE.exec(value.trim());
  const w = readWhen(value, now, timeOnlyDay) ?? (limit ? readWhen(limit[1], now, timeOnlyDay) : undefined);
  if (!limit || !w || w.time) return w;
  const today = now.split(" ")[0];
  const eve = addDays(w.date, -1);
  return { date: eve < today ? today : eve };
}

function readWhen(value: string, now: string, timeOnlyDay?: string): When | undefined {
  const [today, clock] = now.split(" ");
  let text = value.trim();
  // "Tuesday 6 Jan": the date counts, not the weekday, which is where the slip usually is.
  text = text.replace(DATED, "");
  const exact = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(text);
  if (exact) {
    const date = dateOf(+exact[1], +exact[2], +exact[3]);
    if (!date) return undefined;
    return exact[4] !== undefined && +exact[4] < 24 && +exact[5] < 60 ? { date, time: `${pad(+exact[4])}:${exact[5]}` } : { date };
  }
  text = text.toLowerCase();
  const soon = FROM_NOW.exec(text);
  if (soon) return clock ? fromNow(soon, today, clock) : undefined;

  text = text
    .replace(/t(?=\d{1,2}:\d{2})/g, " ")
    .replace(/\b(\d{1,2})\.(\d{2})\b/g, "$1:$2")
    .replace(/[,.]/g, " ")
    .replace(/\bend of (?:the )?(?:business |working )?day\b/g, "eod")
    .replace(/\blater today\b|^(?:right )?now$/g, "today")
    .replace(/\bafter lunch\b/, "14:00")
    .replace(/\bafter work\b/, "18:00")
    .replace(/\b(?:every|each) day\b|\bdaily\b/g, " ")
    .replace(/\b(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve)\b/g, (word) => String(NUMBERS[word]))
    .replace(/\bhalf past (\d{1,2})\b/, "$1:30")
    .replace(/\bquarter past (\d{1,2})\b/, "$1:15")
    .replace(/\bquarter to (\d{1,2})\b/, (_, h) => `${(+h + 10) % 12 + 1}:45`)
    // "7 to 9 jan" starts on the 7th.
    .replace(DAYS_OF_MONTH, "$1 ")
    // Of "2 to 3pm" the start counts. The first hour borrows the "pm", unless that would put it after the second.
    .replace(RANGE, (_, h, min, half, end, endHalf) => `${h}${min || (half || endHalf ? "" : ":00")}${half ?? (endHalf && +h % 12 <= +end % 12 ? endHalf : endHalf === "pm" ? "am" : (endHalf ?? ""))}`);
  // "Friday 5" is a date only if that day is a friday.
  const numbered = new RegExp(`^${DAY} (\\d{1,2})$`).exec(text);
  if (numbered) {
    const date = dayFrom(numbered[2], today);
    if (date && weekdayIndex(date) === DAYS.indexOf(numbered[1].slice(0, 3))) return { date };
  }

  let part: string | undefined;
  text = text.replace(PART, (_, lead, word) => {
    part = word;
    return word === "tonight" || lead === "this " ? " today " : " ";
  });

  /** `sure` when it can't be the other half of the day. */
  let hour: { h: number; min: string; sure: boolean } | undefined;
  const take = (re: RegExp, read: (m: RegExpExecArray) => typeof hour) => {
    const m = hour ? null : re.exec(text);
    const found = m && read(m);
    if (!m || !found) return;
    hour = found;
    text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
  };
  take(/\b(\d{1,2})(?::(\d{2}))? ?([ap]) ?m\b/, (m) => (+m[1] >= 1 && +m[1] <= 12 && +(m[2] ?? 0) < 60 ? { h: (+m[1] % 12) + (m[3] === "p" ? 12 : 0), min: m[2] ?? "00", sure: true } : undefined));
  take(/\b(\d{1,2}):(\d{2})\b/, (m) => (+m[1] < 24 && +m[2] < 60 ? { h: +m[1], min: m[2], sure: m[1].length === 2 && !(part && LATE.has(part)) } : undefined));
  const bare = (m: RegExpExecArray) => (+m[1] < 24 ? { h: +m[1], min: "00", sure: false } : undefined);
  take(HOUR, bare);
  take(/\b(\d{1,2}) ?o'?clock\b/, bare);
  // Whatever number still follows one of these is no day of the month.
  if (/\bat \d/.test(text)) return undefined;

  const tidy = (t: string) => t.replace(/\b(?:at|on|by|before|the|this|in the|around|about|until|till|coming|every|each|first thing|early|late)\b/g, " ").replace(/\s+/g, " ").trim().replace(/^from /, "").replace(/^today today$/, "today");
  text = tidy(text);
  let date = text && !(part && /^\d+$/.test(text)) ? dayFrom(text, today) : undefined;
  if (!date && text) {
    // "tomorrow 9", "9 tonight"
    take(/^(\d{1,2})(?= |$)/, bare);
    take(/(?<= )(\d{1,2})$/, bare);
    text = tidy(text);
    date = text ? dayFrom(text, today) : undefined;
    if (text && !date) return undefined;
  }
  if (!hour && !part && !date) return undefined;
  date ??= timeOnlyDay ?? today;
  if (!hour) return part ? { date, time: PARTS_OF_DAY[part] } : { date };
  return meant(hour, part, date, date === today ? clock : undefined);
}

function fromNow(m: RegExpExecArray, today: string, clock: string): When | undefined {
  const n = /^\d/.test(m[1]) ? +m[1] : NUMBERS[m[1]];
  if (!n) return undefined;
  const [h, min] = clock.split(":").map(Number);
  const total = h * 60 + min + Math.round((n + (m[2] || m[4] ? 0.5 : 0)) * (m[3].startsWith("h") ? 60 : 1));
  return { date: addDays(today, Math.floor(total / 1440)), time: `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}` };
}

/** Settles which half of the day an hour is in. `clock` is given for hours of today. */
function meant({ h, min, sure }: { h: number; min: string; sure: boolean }, part: string | undefined, date: string, clock?: string): When {
  const at = (hours: number) => `${pad(hours)}:${min}`;
  if (sure || h > 12 || h === 0) return { date, time: at(h) };
  if (part && LATE.has(part)) {
    // "Tonight at 1" is after midnight.
    if (part !== "afternoon" && part !== "evening" && (h === 12 || h < 5)) return { date: addDays(date, 1), time: at(h % 12) };
    return { date, time: at(h === 12 ? 12 : h + 12) };
  }
  // From seven to noon people mean the morning, before that the afternoon. For today it's whichever comes next.
  const first = h >= 7 || part === "morning" ? h : h + 12;
  return { date, time: at(clock && first < 12 && !part && at(first) <= clock && at(h + 12) > clock ? h + 12 : first) };
}

function dayFrom(text: string, today: string): string | undefined {
  const [y, m, d] = today.split("-").map(Number);
  const only = (re: string) => new RegExp(`^${re}$`).exec(text);

  if (text === "today") return today;
  if (text === "tomorrow") return addDays(today, 1);
  if (text === "day after tomorrow") return addDays(today, 2);

  let r = only(`(next )?${DAY}`) ?? swapNext(only(`${DAY} next week|next week ${DAY}`));
  if (r) {
    const index = DAYS.indexOf(r[2].slice(0, 3));
    // Weeks start on Sunday here: "next friday" is the one after this week's, "next monday" the coming one.
    if (r[1]) return addDays(today, 7 - weekdayIndex(today) + index);
    return addDays(today, (index - weekdayIndex(today) + 7) % 7 || 7);
  }

  r = only(`(?:in )?${MANY} (day|week|month|year)s?(?: from now| later)?`);
  const n = r && (/^\d/.test(r[1]) ? +r[1] : NUMBERS[r[1]]);
  if (r && n) {
    if (!Number.isInteger(n)) return undefined;
    if (r[2] === "day" || r[2] === "week") return addDays(today, r[2] === "week" ? n * 7 : n);
    const to = monthOf(y, m + n * (r[2] === "year" ? 12 : 1));
    return dateOf(to.y, to.m, Math.min(d, daysIn(to.y, to.m)));
  }

  if (text === "next week") return addDays(today, 8 - weekdayIndex(today));
  if (text === "end of week") return addDays(today, (5 - weekdayIndex(today) + 7) % 7);
  if (text === "weekend") return addDays(today, (6 - weekdayIndex(today) + 7) % 7);
  if (text === "next year") return `${y + 1}-01-01`;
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

  // Day and month with a slash, in either order, when only one order is possible.
  r = only("(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}))?");
  if (r) {
    const [a, b] = [+r[1], +r[2]];
    if (a > 12 === b > 12) return undefined;
    return dayFrom(`${Math.max(a, b)} ${MONTHS[Math.min(a, b) - 1] ?? "?"}${r[3] ? ` ${r[3]}` : ""}`, today);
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

/** "monday next week" read as "next monday". */
const swapNext = (m: RegExpExecArray | null) => m && [m[0], "next ", m[1] ?? m[2]];
/** "jan 7 2028" read as "7 jan 2028". */
const swap = (m: RegExpExecArray | null) => m && [m[0], m[2], m[1], m[3]];
