import { weekdayIndex, weekdayOf } from "@pa/shared";

type Day = { day: string; count: number };

export function weeksOf(days: Day[]): Array<{ from: string; to: string; count: number }> {
  const out = [];
  for (let i = 0; i + 7 <= days.length; i += 7) {
    const week = days.slice(i, i + 7);
    out.push({ from: week[0].day, to: week[6].day, count: week.reduce((n, d) => n + d.count, 0) });
  }
  return out;
}

/** The day of the week on which most gets finished. */
export function bestWeekday(days: Day[]): { name: string; average: number } | undefined {
  const sums = new Map<number, { name: string; sum: number; n: number }>();
  for (const d of days) {
    const at = weekdayIndex(d.day);
    const s = sums.get(at) ?? { name: weekdayOf(d.day), sum: 0, n: 0 };
    sums.set(at, { ...s, sum: s.sum + d.count, n: s.n + 1 });
  }
  const best = [...sums.values()].map((s) => ({ name: s.name, average: s.sum / s.n })).sort((a, b) => b.average - a.average)[0];
  return best?.average ? best : undefined;
}

/** The end of a scale that starts at zero: a round number with room for the tallest bar. */
export function niceTop(max: number): number {
  if (max <= 2) return 2;
  if (max <= 10) return Math.ceil(max / 2) * 2;
  return Math.ceil(max / 5) * 5;
}

/** Keeps a list to `room` rows, the last of which may stand for all the others. */
export function tail<R extends { count: number }>(rows: R[], room: number): { shown: R[]; rest: number } {
  if (rows.length <= room) return { shown: rows, rest: 0 };
  return { shown: rows.slice(0, room - 1), rest: rows.slice(room - 1).reduce((n, r) => n + r.count, 0) };
}
