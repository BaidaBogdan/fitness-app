import type { Bootstrap, Exercise, ProgramItem } from '../api/types';

/** Те, що йде в saveProgram: склад шаблону по порядку. */
export interface ProgramEntry {
  exercise_id: string;
  plan_sets: number | null;
  plan_target: number | null;
  plan_text: string;
}

export type ExerciseInput = Omit<Exercise, 'user_id'>;

const uk = (a: string, b: string) => a.localeCompare(b, 'uk');

export function templateNames(b: Pick<Bootstrap, 'program'>): string[] {
  return [...new Set(b.program.map((p) => p.workout))].sort(uk);
}

export function templateEntries(b: Pick<Bootstrap, 'program'>, workout: string): ProgramEntry[] {
  return b.program
    .filter((p) => p.workout === workout)
    .sort((x, y) => x.order - y.order)
    .map(({ exercise_id, plan_sets, plan_target, plan_text }) => ({ exercise_id, plan_sets, plan_target, plan_text }));
}

/** Шаблони, в яких є вправа. */
export function templatesWith(b: Pick<Bootstrap, 'program'>, exerciseId: string): string[] {
  return [...new Set(b.program.filter((p) => p.exercise_id === exerciseId).map((p) => p.workout))].sort(uk);
}

const LETTERS = 'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЮЯ'.split('');

/** Наступна вільна літера для нового шаблону (А, Б → В). */
export function nextTemplateName(names: string[]): string {
  return LETTERS.find((l) => !names.includes(l)) ?? `Шаблон ${names.length + 1}`;
}

const PLAN_PREFIX = /^\s*\d+\s*[×xх*]\s*\d+(?:[.,]\d+)?(?:\s*(?:сек|с)\.?(?=\s|$))?/i;

/**
 * Текст плану: "3×12", "3×45 с". Якщо в старому тексті був хвіст ("на ногу", "до відмови") — він лишається.
 * Без кількості підходів — порожньо; без цілі — "3 підходи".
 */
export function planText(prev: string, sets: number | null, target: number | null, unit: 'reps' | 'sec', perSide = false): string {
  if (!sets) return '';
  const head = target ? `${sets}×${fmtNum(target)}${unit === 'sec' ? ' с' : ''}` : `${sets} підх.`;
  const tail = PLAN_PREFIX.test(prev) ? prev.replace(PLAN_PREFIX, '').trim() : '';
  const side = perSide && !/на\s+(ногу|руку|сторону|бік)/i.test(tail) ? 'на сторону' : '';
  return [head, tail, side].filter(Boolean).join(' ');
}

const fmtNum = (n: number) => String(Math.round(n * 100) / 100);

export function moveItem<T>(arr: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= arr.length) return arr;
  const out = [...arr];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export function newExerciseId(): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().replace(/-/g, '') : Math.random().toString(16).slice(2) + Date.now().toString(16);
  return `e_${rnd.slice(0, 10)}`;
}

/** Типовий план для щойно доданої вправи. */
export function defaultEntry(ex: Pick<Exercise, 'exercise_id' | 'unit' | 'per_side'>): ProgramEntry {
  const target = ex.unit === 'sec' ? 30 : 12;
  return { exercise_id: ex.exercise_id, plan_sets: 3, plan_target: target, plan_text: planText('', 3, target, ex.unit, ex.per_side) };
}

/** Вправи для вибору: спершу з підказаного списку (напр., пропущені з шаблону), далі решта активних за назвою. */
export function pickerGroups(exercises: Exercise[], exclude: Set<string>, suggested: string[] = []) {
  const byId = new Map(exercises.map((e) => [e.exercise_id, e]));
  const top = suggested.filter((id) => !exclude.has(id)).map((id) => byId.get(id)).filter((e): e is Exercise => !!e && e.active);
  const topIds = new Set(top.map((e) => e.exercise_id));
  const rest = exercises.filter((e) => e.active && !exclude.has(e.exercise_id) && !topIds.has(e.exercise_id)).sort((a, b) => uk(a.name, b.name));
  return { suggested: top, rest };
}

export function toProgramItems(userId: string, workout: string, entries: ProgramEntry[]): ProgramItem[] {
  return entries.map((e, i) => ({ user_id: userId, workout, order: i + 1, ...e }));
}
