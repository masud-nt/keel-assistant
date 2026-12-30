/** Calendar maths shared by the server and the phone. Days are "YYYY-MM-DD", times are "HH:MM", both local to a zone. */

export type LocalNow = { iso: string; weekday: string; date: string; time: string };

export type Zone = {
  tz: string;
  /** Minutes east of UTC at an instant. */
  offsetAt(ms: number): number;
  /** A local wall-clock time as an ISO instant carrying the zone's offset. */
  toIso(date: string, time: string): string;
  /** The local day and time of an instant. */
  toLocal(iso: string | number | Date): { date: string; time: string };
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const p2 = (n: number) => String(n).padStart(2, "0");
const QUARTER_HOUR = 15 * 60_000;

function offsetText(min: number): string {
  const abs = Math.abs(min);
  return `${min >= 0 ? "+" : "-"}${p2(Math.floor(abs / 60))}:${p2(abs % 60)}`;
}

function utcParts(ms: number): { date: string; time: string } {
  const d = new Date(ms);
  return { date: d.toISOString().slice(0, 10), time: `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}` };
}

const zones = new Map<string, Zone>();

/** Zone helpers for an IANA name. Offsets are cached because Intl is slow on phones. */
export function zoneFor(tz: string): Zone {
  const known = zones.get(tz);
  if (known) return known;

  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const offsets = new Map<number, number>();

  // Every zone changes its offset on a quarter-hour boundary, so one lookup per quarter hour is exact.
  const offsetAt = (ms: number): number => {
    const slot = Math.floor(ms / QUARTER_HOUR);
    const hit = offsets.get(slot);
    if (hit !== undefined) return hit;
    const at = slot * QUARTER_HOUR;
    const f = Object.fromEntries(format.formatToParts(new Date(at)).map((p) => [p.type, p.value]));
    const local = Date.UTC(+f.year, +f.month - 1, +f.day, +f.hour % 24, +f.minute, +f.second);
    const min = Math.round((local - at) / 60_000);
    offsets.set(slot, min);
    return min;
  };

  const zone: Zone = {
    tz,
    offsetAt,
    toIso(date, time) {
      const wall = Date.parse(`${date}T${time}:00Z`);
      let off = offsetAt(wall);
      off = offsetAt(wall - off * 60_000);
      return `${date}T${time}:00${offsetText(off)}`;
    },
    toLocal(at) {
      const ms = typeof at === "number" ? at : at instanceof Date ? at.getTime() : Date.parse(at);
      return utcParts(ms + offsetAt(ms) * 60_000);
    },
  };
  zones.set(tz, zone);
  return zone;
}

export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);

export function addDays(day: string, n: number): string {
  return new Date(dayMs(day) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function dayDiff(from: string, to: string): number {
  return Math.round((dayMs(to) - dayMs(from)) / 86_400_000);
}

/** 0 = Sunday … 6 = Saturday. */
export const weekdayIndex = (day: string): number => new Date(dayMs(day)).getUTCDay();
export const weekdayOf = (day: string): string => WEEKDAYS[weekdayIndex(day)];

/** The wall clock in `tz`, with an ISO string carrying the zone offset. */
export function localNow(tz: string, now: Date): LocalNow {
  const zone = zoneFor(tz);
  const off = zone.offsetAt(now.getTime());
  const { date, time } = zone.toLocal(now);
  return { iso: `${date}T${time}:${p2(now.getUTCSeconds())}${offsetText(off)}`, weekday: weekdayOf(date), date, time };
}

/** The next `days` local days after today, e.g. ["Wednesday 2026-12-09", …]. Models need this for weekday maths. */
export function upcomingDays(today: string, days = 14): string[] {
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(today, i + 1);
    return `${weekdayOf(day)} ${day}`;
  });
}
