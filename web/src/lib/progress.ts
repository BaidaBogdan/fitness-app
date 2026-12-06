import type { Bootstrap, Exercise } from '../api/types';
import { addDays, type ISODate, weekStart } from './dates';

/** Оцінка повторного максимуму за Епле: w × (1 + r/30); для 1 повтору — сама вага. */
export function epley(weight: number, reps: number): number {
  if (weight <= 0 || reps <= 0) return 0;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

export type MetricId = 'top' | 'e1rm' | 'volume' | 'total' | 'best';

export interface ExercisePoint {
  session_id: string;
  date: ISODate;
  sets: { weight_kg: number; value: number }[];
  weight_note: string;
  /** найбільша вага в підході */
  top: number;
  /** найкраща оцінка 1ПМ серед підходів */
  e1rm: number;
  /** тоннаж: Σ вага × повтори */
  volume: number;
  /** Σ повторів (або секунд) — як колонка «Всього» */
  total: number;
  /** найкращий підхід за повторами/секундами */
  best: number;
  /** метрики, у яких це тренування — новий рекорд */
  prs: MetricId[];
}

export type ExerciseKind = 'weighted' | 'bodyweight' | 'timed';

export function exerciseKind(ex: Pick<Exercise, 'unit'>, points: Pick<ExercisePoint, 'top'>[]): ExerciseKind {
  if (ex.unit === 'sec') return 'timed';
  return points.some((p) => p.top > 0) ? 'weighted' : 'bodyweight';
}

/** Метрики, за якими фіксуємо рекорд (більше повторів з легшою вагою — не рекорд). */
export function prMetricsFor(kind: ExerciseKind): MetricId[] {
  return kind === 'weighted' ? ['top', 'e1rm', 'volume'] : ['total', 'best'];
}

/** Які метрики мають сенс для типу вправи; перша — основна. */
export function metricsFor(kind: ExerciseKind): MetricId[] {
  if (kind === 'weighted') return ['top', 'e1rm', 'volume', 'total'];
  return ['total', 'best'];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Історія вправи по тренуваннях (від старих до нових) з позначками рекордів. */
export function exerciseHistory(b: Bootstrap, exerciseId: string): ExercisePoint[] {
  const ex = b.exercises.find((e) => e.exercise_id === exerciseId);
  const timed = ex?.unit === 'sec';
  const byDate = new Map(b.sessions.map((s) => [s.session_id, s]));
  const grouped = new Map<string, { weight_kg: number; value: number; set_no: number; weight_note: string }[]>();
  for (const s of b.sets) {
    if (s.exercise_id !== exerciseId || !s.done || !byDate.has(s.session_id)) continue;
    const arr = grouped.get(s.session_id) ?? [];
    arr.push(s);
    grouped.set(s.session_id, arr);
  }
  const points: ExercisePoint[] = [...grouped.entries()]
    .map(([sid, sets]) => {
      sets.sort((x, y) => x.set_no - y.set_no);
      const s = byDate.get(sid)!;
      return {
        session_id: sid,
        date: s.date,
        created: s.created_at,
        sets: sets.map((x) => ({ weight_kg: x.weight_kg, value: x.value })),
        weight_note: sets.find((x) => x.weight_note)?.weight_note ?? '',
        top: Math.max(...sets.map((x) => x.weight_kg)),
        e1rm: timed ? 0 : round1(Math.max(...sets.map((x) => epley(x.weight_kg, x.value)))),
        volume: timed ? 0 : Math.round(sets.reduce((n, x) => n + x.weight_kg * x.value, 0)),
        total: sets.reduce((n, x) => n + x.value, 0),
        best: Math.max(...sets.map((x) => x.value)),
        prs: [] as MetricId[]
      };
    })
    .sort((x, y) => (x.date + x.created < y.date + y.created ? -1 : 1))
    .map(({ created: _c, ...p }) => p);

  const metrics = prMetricsFor(exerciseKind({ unit: timed ? 'sec' : 'reps' }, points));
  const best = new Map<MetricId, number>();
  points.forEach((p, i) => {
    for (const m of metrics) {
      const prev = best.get(m);
      if (i > 0 && prev != null && p[m] > prev && p[m] > 0) p.prs.push(m);
      best.set(m, Math.max(prev ?? -Infinity, p[m]));
    }
  });
  return points;
}

export interface ExerciseOverview {
  exercise: Exercise;
  kind: ExerciseKind;
  sessions: number;
  first: ExercisePoint;
  last: ExercisePoint;
  /** зміна основної метрики: остання − перша */
  change: number;
  lastPrDate: ISODate | null;
}

/** Зведення по всіх вправах з історією — у порядку програми (А, Б…), далі решта за назвою. */
export function exercisesOverview(b: Bootstrap): ExerciseOverview[] {
  const order = new Map<string, string>();
  [...b.program]
    .sort((x, y) => x.workout.localeCompare(y.workout, 'uk') || x.order - y.order)
    .forEach((p, i) => !order.has(p.exercise_id) && order.set(p.exercise_id, String(i).padStart(4, '0')));
  const out: ExerciseOverview[] = [];
  for (const ex of b.exercises) {
    const pts = exerciseHistory(b, ex.exercise_id);
    if (!pts.length) continue;
    const kind = exerciseKind(ex, pts);
    const main = metricsFor(kind)[0];
    const prPts = pts.filter((p) => p.prs.length);
    out.push({
      exercise: ex,
      kind,
      sessions: pts.length,
      first: pts[0],
      last: pts[pts.length - 1],
      change: round1(pts[pts.length - 1][main] - pts[0][main]),
      lastPrDate: prPts.length ? prPts[prPts.length - 1].date : null
    });
  }
  const key = (o: ExerciseOverview) => order.get(o.exercise.exercise_id) ?? '9999' + o.exercise.name;
  return out.sort((x, y) => key(x).localeCompare(key(y), 'uk'));
}

export interface RecentPr {
  exercise: Exercise;
  kind: ExerciseKind;
  date: ISODate;
  metric: MetricId;
  value: number;
  previous: number;
}

/** Рекорди за останні `days` днів — по одному (найсвіжішому, за основною доступною метрикою) на вправу. */
export function recentPrs(b: Bootstrap, today: ISODate, days = 30): RecentPr[] {
  const from = addDays(today, -(days - 1));
  const out: RecentPr[] = [];
  for (const ex of b.exercises) {
    const pts = exerciseHistory(b, ex.exercise_id);
    const kind = exerciseKind(ex, pts);
    const metrics = prMetricsFor(kind);
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      if (p.date < from) break;
      const m = metrics.find((x) => p.prs.includes(x));
      if (!m) continue;
      const previous = Math.max(...pts.slice(0, i).map((q) => q[m]));
      out.push({ exercise: ex, kind, date: p.date, metric: m, value: p[m], previous });
      break;
    }
  }
  return out.sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : x.exercise.name.localeCompare(y.exercise.name, 'uk')));
}

/** Тоннаж (без вправ на час) за поточний і минулий тиждень. */
export function weeklyVolume(b: Bootstrap, today: ISODate): { thisWeek: number; lastWeek: number } {
  const ws = weekStart(today);
  const prevWs = addDays(ws, -7);
  const timed = new Set(b.exercises.filter((e) => e.unit === 'sec').map((e) => e.exercise_id));
  const date = new Map(b.sessions.map((s) => [s.session_id, s.date]));
  let thisWeek = 0;
  let lastWeek = 0;
  for (const s of b.sets) {
    const d = date.get(s.session_id);
    if (!d || !s.done || timed.has(s.exercise_id)) continue;
    const v = s.weight_kg * s.value;
    if (d >= ws && d <= today) thisWeek += v;
    else if (d >= prevWs && d < ws) lastWeek += v;
  }
  return { thisWeek: Math.round(thisWeek), lastWeek: Math.round(lastWeek) };
}

export const METRIC_LABEL: Record<MetricId, string> = {
  top: 'Вага',
  e1rm: '1ПМ',
  volume: 'Тоннаж',
  total: 'Всього',
  best: 'Макс'
};

/** Значення метрики з одиницями. */
export function formatMetric(m: MetricId, v: number, kind: ExerciseKind): string {
  const n = Number.isInteger(v) ? String(v) : v.toFixed(1);
  if (m === 'top' || m === 'e1rm' || m === 'volume') return `${m === 'volume' ? v.toLocaleString('uk') : n} кг`;
  return kind === 'timed' ? `${n} с` : `${n} повт`;
}
