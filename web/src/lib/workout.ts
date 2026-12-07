import type { Bootstrap, ProgramItem, Session } from '../api/types';

// ---------- типи ----------

export interface DraftSet {
  weight_kg: string; // рядки — бо це значення інпутів
  value: string;
  done: boolean;
}

export interface DraftExercise {
  exercise_id: string;
  plan_text: string;
  plan_sets: number | null;
  plan_target: number | null;
  weight_note: string;
  next_hint: string;
  sets: DraftSet[];
  /** додана вручну під час цього редагування (можна прибрати, поки нема виконаних підходів) */
  added?: boolean;
}

export interface Draft {
  session_id: string;
  date: string;
  workout: string;
  notes: string;
  /** редагування вже збереженого тренування */
  existing: boolean;
  exercises: DraftExercise[];
}

export interface LastPerformance {
  session_id: string;
  date: string;
  plan_text: string;
  next_hint: string;
  sets: { weight_kg: number; weight_note: string; value: number }[];
}

export interface SessionPayload {
  session: { session_id: string; date: string; workout: string; notes: string };
  exercises: {
    exercise_id: string;
    order: number;
    plan_text: string;
    next_hint: string;
    sets: { set_no: number; weight_kg: number; weight_note: string; value: number; done: boolean }[];
  }[];
}

// ---------- історія ----------

const byDateDesc = (a: Session, b: Session) =>
  a.date + a.created_at < b.date + b.created_at ? 1 : a.date + a.created_at > b.date + b.created_at ? -1 : 0;

/** Останні `limit` виконань вправи, найсвіжіше першим (до дати `before`, без сесії `excludeSessionId`). */
export function recentPerformances(
  b: Bootstrap,
  exerciseId: string,
  opts: { before?: string; excludeSessionId?: string } = {},
  limit = 2
): LastPerformance[] {
  const sessions = b.sessions
    .filter((s) => s.session_id !== opts.excludeSessionId && (!opts.before || s.date <= opts.before))
    .sort(byDateDesc);
  const out: LastPerformance[] = [];
  for (const s of sessions) {
    if (out.length >= limit) break;
    const sets = b.sets
      .filter((x) => x.session_id === s.session_id && x.exercise_id === exerciseId && x.done)
      .sort((x, y) => x.set_no - y.set_no);
    if (!sets.length) continue;
    const se = b.sessionExercises.find((x) => x.session_id === s.session_id && x.exercise_id === exerciseId);
    out.push({
      session_id: s.session_id,
      date: s.date,
      plan_text: se?.plan_text ?? '',
      next_hint: se?.next_hint ?? '',
      sets: sets.map((x) => ({ weight_kg: x.weight_kg, weight_note: x.weight_note, value: x.value }))
    });
  }
  return out;
}

/** Останнє виконання вправи (до дати `before`, не враховуючи сесію `excludeSessionId`). */
export function lastPerformance(
  b: Bootstrap,
  exerciseId: string,
  opts: { before?: string; excludeSessionId?: string } = {}
): LastPerformance | null {
  return recentPerformances(b, exerciseId, opts, 1)[0] ?? null;
}

/** Підказка «Ап»: лише якщо минулого разу свідомо позначено «Ап наступного разу». */
export function shouldGoUp(last: LastPerformance | null): boolean {
  return last?.next_hint === 'up';
}

/** "3×15", "3×45 с", "4×10 на ногу" → підходи і ціль; інакше null. */
export function parsePlan(text: string): { sets: number; target: number } | null {
  const m = /^\s*(\d+)\s*[×xх*]\s*(\d+(?:[.,]\d+)?)/i.exec(text);
  if (!m) return null;
  const sets = Number(m[1]);
  const target = Number(m[2].replace(',', '.'));
  return sets > 0 && target > 0 ? { sets, target } : null;
}

/** План виконано повністю: не менше підходів, ніж у плані, і в кожному з них — ціль або більше. */
export function planMet(p: LastPerformance, fallback: { plan_sets: number | null; plan_target: number | null }): boolean {
  const plan = parsePlan(p.plan_text) ?? (fallback.plan_sets && fallback.plan_target ? { sets: fallback.plan_sets, target: fallback.plan_target } : null);
  if (!plan || p.sets.length < plan.sets) return false;
  return p.sets.slice(0, plan.sets).every((s) => s.value >= plan.target);
}

export type AutoUp =
  | { kind: 'weight'; from: number; to: number; step: number }
  | { kind: 'reps' }
  | { kind: 'sec' };

const maxWeight = (p: LastPerformance) => Math.max(...p.sets.map((s) => s.weight_kg));

/**
 * Автоматична (другорядна) підказка «Ап»: план виконано два тренування поспіль
 * і вагу між ними ще не піднімали. Крок: +2.5 кг (для ваг до 10 кг — +1 кг).
 * Без ваги (власна вага) — більше повторів, для вправ на час — довше.
 */
export function autoUpHint(
  recent: LastPerformance[],
  fallback: { plan_sets: number | null; plan_target: number | null },
  unit: 'reps' | 'sec'
): AutoUp | null {
  const [last, prev] = recent;
  if (!last || !prev) return null;
  if (!planMet(last, fallback) || !planMet(prev, fallback)) return null;
  const w = maxWeight(last);
  if (w > maxWeight(prev)) return null; // вагу вже підняли — план на новій вазі виконано лише раз
  if (w <= 0) return { kind: unit === 'sec' ? 'sec' : 'reps' };
  const step = w < 10 ? 1 : 2.5;
  return { kind: 'weight', from: w, to: Math.round((w + step) * 100) / 100, step };
}

// ---------- чернетка ----------

const fmt = (n: number) => String(Math.round(n * 100) / 100);

export function newSessionId(userId: string, date: string): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(16).slice(2, 10);
  return `s_${userId}_${date}_${rnd}`;
}

/** Вправа в чернетці: вага — з минулого разу, повтори — порожні (минулі як підказка). */
export function draftExercise(
  b: Bootstrap,
  exerciseId: string,
  plan: Pick<ProgramItem, 'plan_text' | 'plan_sets' | 'plan_target'> | null,
  date: string,
  excludeSessionId?: string
): DraftExercise {
  const last = lastPerformance(b, exerciseId, { before: date, excludeSessionId });
  const count = Math.max(plan?.plan_sets ?? 0, last?.sets.length ?? 0, 1);
  return {
    exercise_id: exerciseId,
    plan_text: plan?.plan_text ?? '',
    plan_sets: plan?.plan_sets ?? null,
    plan_target: plan?.plan_target ?? null,
    weight_note: last?.sets[0]?.weight_note ?? '',
    next_hint: '',
    sets: Array.from({ length: count }, (_, i) => {
      const ls = last?.sets[i] ?? last?.sets[last.sets.length - 1];
      return { weight_kg: ls ? fmt(ls.weight_kg) : '', value: '', done: false };
    })
  };
}

/** Нова чернетка за шаблоном. */
export function buildDraft(b: Bootstrap, workout: string, date: string, sessionId: string): Draft {
  const items = b.program.filter((p) => p.workout === workout).sort((x, y) => x.order - y.order);
  return {
    session_id: sessionId,
    date,
    workout,
    notes: '',
    existing: false,
    exercises: items.map((p) => draftExercise(b, p.exercise_id, p, date))
  };
}

/** Додає вправу в чернетку (план — з шаблону цього тренування, якщо вона там є). */
export function addToDraft(b: Bootstrap, d: Draft, exerciseId: string): Draft {
  if (d.exercises.some((e) => e.exercise_id === exerciseId)) return d;
  const plan = b.program.find((p) => p.workout === d.workout && p.exercise_id === exerciseId) ?? null;
  const ex = { ...draftExercise(b, exerciseId, plan, d.date, d.session_id), added: true };
  return { ...d, exercises: [...d.exercises, ex] };
}

/** Вправи шаблону, яких ще немає в чернетці (пропущені), — у порядку шаблону. */
export function missingFromTemplate(b: Bootstrap, d: Draft): string[] {
  const have = new Set(d.exercises.map((e) => e.exercise_id));
  return b.program
    .filter((p) => p.workout === d.workout && !have.has(p.exercise_id))
    .sort((x, y) => x.order - y.order)
    .map((p) => p.exercise_id);
}

/** Чернетка з уже збереженого тренування (для редагування). */
export function draftFromSession(b: Bootstrap, sessionId: string): Draft | null {
  const s = b.sessions.find((x) => x.session_id === sessionId);
  if (!s) return null;
  const ses = b.sessionExercises.filter((x) => x.session_id === sessionId).sort((x, y) => x.order - y.order);
  return {
    session_id: s.session_id,
    date: s.date,
    workout: s.workout,
    notes: s.notes,
    existing: true,
    exercises: ses.map((se) => {
      const prog = b.program.find((p) => p.workout === s.workout && p.exercise_id === se.exercise_id);
      const sets = b.sets.filter((x) => x.session_id === sessionId && x.exercise_id === se.exercise_id).sort((x, y) => x.set_no - y.set_no);
      return {
        exercise_id: se.exercise_id,
        plan_text: se.plan_text,
        plan_sets: prog?.plan_sets ?? null,
        plan_target: prog?.plan_target ?? null,
        weight_note: sets[0]?.weight_note ?? '',
        next_hint: se.next_hint,
        sets: sets.length
          ? sets.map((x) => ({ weight_kg: fmt(x.weight_kg), value: fmt(x.value), done: x.done }))
          : [{ weight_kg: '', value: '', done: false }]
      };
    })
  };
}

export const parseNum = (s: string): number | null => {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** У запит ідуть лише виконані підходи; вправи без підходів і без позначки — пропускаються. */
export function draftToPayload(d: Draft): SessionPayload {
  const exercises: SessionPayload['exercises'] = [];
  d.exercises.forEach((ex) => {
    const sets = ex.sets
      .filter((s) => s.done && parseNum(s.value) != null)
      .map((s, i) => ({
        set_no: i + 1,
        weight_kg: parseNum(s.weight_kg) ?? 0,
        weight_note: ex.weight_note.trim(),
        value: parseNum(s.value)!,
        done: true
      }));
    if (!sets.length && !ex.next_hint) return;
    exercises.push({ exercise_id: ex.exercise_id, order: exercises.length + 1, plan_text: ex.plan_text, next_hint: ex.next_hint, sets });
  });
  return {
    session: { session_id: d.session_id, date: d.date, workout: d.workout, notes: d.notes.trim() },
    exercises
  };
}

// ---------- підсумки ----------

export interface SessionStats {
  exercises: number;
  sets: number;
  reps: number;
  tonnage: number;
}

export function sessionStats(b: Bootstrap, sessionId: string): SessionStats {
  const unit = new Map(b.exercises.map((e) => [e.exercise_id, e.unit]));
  const sets = b.sets.filter((s) => s.session_id === sessionId && s.done);
  let reps = 0;
  let tonnage = 0;
  for (const s of sets) {
    if (unit.get(s.exercise_id) === 'sec') continue;
    reps += s.value;
    tonnage += s.weight_kg * s.value;
  }
  return { exercises: new Set(sets.map((s) => s.exercise_id)).size, sets: sets.length, reps, tonnage: Math.round(tonnage) };
}

/** Короткий запис підходів: "20 кг · 15/15/12" або "20/22 кг · 15/12". */
export function formatSets(sets: { weight_kg: number; value: number }[], unit: 'reps' | 'sec'): string {
  if (!sets.length) return '—';
  const weights = [...new Set(sets.map((s) => s.weight_kg))];
  const w = weights.every((x) => x === 0) ? '' : `${weights.map(fmt).join('/')} кг · `;
  const v = sets.map((s) => fmt(s.value)).join('/');
  return w + v + (unit === 'sec' ? ' с' : '');
}
