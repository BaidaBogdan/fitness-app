import { addDays, diffDays, type ISODate, weekStart } from './dates';

export interface WeightEntry {
  date: ISODate;
  weight_kg: number;
}

export interface WeekStat {
  weekStart: ISODate;
  avg: number;
  count: number;
  min: number;
  max: number;
}

export interface RollingPoint {
  date: ISODate;
  weight: number;
  rolling: number;
}

export interface WeightSummary {
  latest: WeightEntry | null;
  todayLogged: boolean;
  thisWeek: WeekStat | null;
  lastWeek: WeekStat | null;
  /** середня цього тижня − середня минулого */
  weekDelta: number | null;
  weekDeltaPct: number | null;
  /** остання ковзна 7-денна середня */
  rolling7: number | null;
  start: WeightEntry | null;
  sinceStart: number | null;
  min: WeightEntry | null;
  max: WeightEntry | null;
  /** днів без зважування за останні 30 (рахуючи від першого запису) */
  missedLast30: number;
  daysTrackedLast30: number;
}

export const round1 = (n: number) => Math.round(n * 10) / 10;
export const round2 = (n: number) => Math.round(n * 100) / 100;

export function sortByDate(entries: WeightEntry[]): WeightEntry[] {
  return [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function weeklyStats(entries: WeightEntry[]): WeekStat[] {
  const map = new Map<ISODate, number[]>();
  for (const e of entries) {
    const w = weekStart(e.date);
    const arr = map.get(w) ?? [];
    arr.push(e.weight_kg);
    map.set(w, arr);
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([ws, arr]) => ({
      weekStart: ws,
      avg: round2(arr.reduce((s, x) => s + x, 0) / arr.length),
      count: arr.length,
      min: Math.min(...arr),
      max: Math.max(...arr)
    }));
}

/** Ковзна середня за 7 календарних днів [d-6, d] по наявних записах. */
export function rolling7(entries: WeightEntry[]): RollingPoint[] {
  const sorted = sortByDate(entries);
  let lo = 0;
  let sum = 0;
  return sorted.map((e, i) => {
    sum += e.weight_kg;
    while (diffDays(e.date, sorted[lo].date) > 6) {
      sum -= sorted[lo].weight_kg;
      lo++;
    }
    return { date: e.date, weight: e.weight_kg, rolling: round2(sum / (i - lo + 1)) };
  });
}

export function summarize(entries: WeightEntry[], today: ISODate): WeightSummary {
  const sorted = sortByDate(entries).filter((e) => e.date <= today);
  const empty: WeightSummary = {
    latest: null, todayLogged: false, thisWeek: null, lastWeek: null, weekDelta: null, weekDeltaPct: null,
    rolling7: null, start: null, sinceStart: null, min: null, max: null, missedLast30: 0, daysTrackedLast30: 0
  };
  if (!sorted.length) return empty;

  const latest = sorted[sorted.length - 1];
  const start = sorted[0];
  const weeks = weeklyStats(sorted);
  const thisWs = weekStart(today);
  const lastWs = addDays(thisWs, -7);
  const thisWeek = weeks.find((w) => w.weekStart === thisWs) ?? null;
  const lastWeek = weeks.find((w) => w.weekStart === lastWs) ?? null;
  const weekDelta = thisWeek && lastWeek ? round2(thisWeek.avg - lastWeek.avg) : null;

  let min = sorted[0];
  let max = sorted[0];
  for (const e of sorted) {
    if (e.weight_kg < min.weight_kg) min = e;
    if (e.weight_kg > max.weight_kg) max = e;
  }

  const roll = rolling7(sorted);
  const windowStart = [addDays(today, -29), start.date].sort().pop()!;
  const daysInWindow = diffDays(today, windowStart) + 1;
  const tracked = new Set(sorted.filter((e) => e.date >= windowStart).map((e) => e.date)).size;

  return {
    latest,
    todayLogged: latest.date === today,
    thisWeek,
    lastWeek,
    weekDelta,
    weekDeltaPct: weekDelta !== null && lastWeek ? round2((weekDelta / lastWeek.avg) * 100) : null,
    rolling7: roll[roll.length - 1].rolling,
    start,
    sinceStart: round2(latest.weight_kg - start.weight_kg),
    min,
    max,
    missedLast30: daysInWindow - tracked,
    daysTrackedLast30: tracked
  };
}
