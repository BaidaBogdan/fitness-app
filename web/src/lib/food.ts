import { addDays, type ISODate } from './dates';
import type { FoodRow, FoodTargetRow, FoodTargets } from '../api/types';

export interface Macros {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
}

export const MACROS = [
  { key: 'protein', label: 'Білки', short: 'Б' },
  { key: 'fat', label: 'Жири', short: 'Ж' },
  { key: 'carbs', label: 'Вуглеводи', short: 'В' }
] as const;

const ZERO: Macros = { kcal: 0, protein: 0, fat: 0, carbs: 0 };

export function sum(rows: FoodRow[]): Macros {
  return rows.reduce(
    (a, r) => ({
      kcal: a.kcal + (r.kcal ?? 0),
      protein: a.protein + (r.protein ?? 0),
      fat: a.fat + (r.fat ?? 0),
      carbs: a.carbs + (r.carbs ?? 0)
    }),
    ZERO
  );
}

export function dayTotals(food: FoodRow[], date: ISODate): Macros {
  return sum(food.filter((r) => r.date === date));
}

export interface Meal {
  meal_id: string;
  meal: string;
  items: FoodRow[];
  totals: Macros;
}

/** Прийоми їжі за день у порядку, в якому їх записано в таблиці. */
export function groupByMeal(food: FoodRow[], date: ISODate): Meal[] {
  const map = new Map<string, FoodRow[]>();
  for (const r of food) {
    if (r.date !== date) continue;
    const id = r.meal_id || r.meal || 'інше';
    map.set(id, [...(map.get(id) ?? []), r]);
  }
  return [...map].map(([meal_id, items]) => ({ meal_id, meal: items[0].meal || 'Без назви', items, totals: sum(items) }));
}

/** Історія цілей, відсортована за from_date (приймає і старий формат — один обʼєкт). */
export function targetHistory(raw: FoodTargetRow[] | FoodTargetRow | null | undefined): FoodTargetRow[] {
  const list = Array.isArray(raw) ? raw : raw ? [{ ...raw, from_date: raw.from_date ?? '' }] : [];
  return [...list].sort((a, b) => (a.from_date ?? '').localeCompare(b.from_date ?? ''));
}

/** Ціль, що діяла в цей день: останній рядок з from_date <= date. */
export function targetFor(history: FoodTargetRow[], date: ISODate): FoodTargetRow | null {
  let found: FoodTargetRow | null = null;
  for (const t of history) if ((t.from_date ?? '') <= date) found = t;
  return found;
}

/** 7 днів, що закінчуються датою `end` (включно), з ціллю, що діяла кожного дня. */
export function weekSeries(
  food: FoodRow[],
  end: ISODate,
  history: FoodTargetRow[] = []
): (Macros & { date: ISODate; logged: boolean; target: number | null })[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(end, i - 6);
    const rows = food.filter((r) => r.date === date);
    return { date, logged: rows.length > 0, target: targetFor(history, date)?.kcal ?? null, ...sum(rows) };
  });
}

/** Середнє лише по днях, де щось записано (порожній день ≠ нуль калорій); target — середня ціль тих днів. */
export function avgLogged(days: (Macros & { logged: boolean; target?: number | null })[]): (Macros & { days: number; target: number | null }) | null {
  const logged = days.filter((d) => d.logged);
  if (!logged.length) return null;
  const n = logged.length;
  const s = logged.reduce((a, d) => ({ kcal: a.kcal + d.kcal, protein: a.protein + d.protein, fat: a.fat + d.fat, carbs: a.carbs + d.carbs }), ZERO);
  const withTarget = logged.filter((d) => d.target != null);
  const target = withTarget.length ? withTarget.reduce((a, d) => a + d.target!, 0) / withTarget.length : null;
  return { kcal: s.kcal / n, protein: s.protein / n, fat: s.fat / n, carbs: s.carbs / n, days: n, target };
}

/** Частка цілі 0..∞ (null, якщо цілі немає). */
export function pct(value: number, target: number | null | undefined): number | null {
  return target ? value / target : null;
}

export function remaining(totals: Macros, targets: FoodTargets | null | undefined): number | null {
  return targets ? Math.round(targets.kcal - totals.kcal) : null;
}

export const fmtKcal = (n: number) => Math.round(n).toLocaleString('uk');
export const fmtG = (n: number | null | undefined) => (n == null ? '—' : String(Math.round(n)));
