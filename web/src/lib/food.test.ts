import { describe, expect, it } from 'vitest';
import type { FoodRow } from '../api/types';
import { avgLogged, dayTotals, groupByMeal, remaining, targetFor, targetHistory, weekSeries } from './food';

const row = (date: string, meal_id: string, meal: string, kcal: number | null, protein = 0, fat = 0, carbs = 0): FoodRow => ({
  entry_id: Math.random().toString(),
  user_id: 'u1',
  date,
  meal_id,
  meal,
  item: 'x',
  grams: null,
  kcal,
  protein,
  fat,
  carbs,
  note: '',
  created_at: ''
});

const food = [
  row('2026-12-14', 'd-snidanok', 'Сніданок', 215, 19, 14.5, 1),
  row('2026-12-14', 'd-obid', 'Обід', 330, 50, 14, 0),
  row('2026-12-14', 'd-snidanok', 'Сніданок', 240, 12.5, 8, 31),
  row('2026-12-14', 'd-obid', 'Обід', null),
  row('2026-12-12', 'x-obid', 'Обід', 1000, 60, 30, 100)
];

describe('food', () => {
  it('dayTotals рахує лише свій день і пропускає порожні числа', () => {
    expect(dayTotals(food, '2026-12-14')).toEqual({ kcal: 785, protein: 81.5, fat: 36.5, carbs: 32 });
    expect(dayTotals(food, '2026-12-13').kcal).toBe(0);
  });

  it('groupByMeal зберігає порядок і групує за meal_id', () => {
    const meals = groupByMeal(food, '2026-12-14');
    expect(meals.map((m) => m.meal)).toEqual(['Сніданок', 'Обід']);
    expect(meals[0].items).toHaveLength(2);
    expect(meals[0].totals.kcal).toBe(455);
  });

  it('weekSeries і середнє по записаних днях', () => {
    const week = weekSeries(food, '2026-12-14');
    expect(week).toHaveLength(7);
    expect(week[0].date).toBe('2026-12-08');
    expect(week.filter((d) => d.logged).map((d) => d.date)).toEqual(['2026-12-12', '2026-12-14']);
    const avg = avgLogged(week)!;
    expect(avg.days).toBe(2);
    expect(avg.kcal).toBe((785 + 1000) / 2);
    expect(avgLogged(weekSeries([], '2026-12-14'))).toBeNull();
  });

  it('remaining', () => {
    expect(remaining({ kcal: 785, protein: 0, fat: 0, carbs: 0 }, { kcal: 2300, protein: null, fat: null, carbs: null })).toBe(1515);
    expect(remaining({ kcal: 785, protein: 0, fat: 0, carbs: 0 }, null)).toBeNull();
  });

  it('ціль за датою: діє з from_date до наступної', () => {
    const t = (from_date: string, kcal: number) => ({ user_id: 'u1', from_date, updated_at: '', kcal, protein: 165, fat: 80, carbs: 255 });
    const h = targetHistory([t('2026-12-13', 2650), t('2026-12-01', 2400)]);
    expect(h.map((x) => x.kcal)).toEqual([2400, 2650]);
    expect(targetFor(h, '2026-11-30')).toBeNull();
    expect(targetFor(h, '2026-12-12')!.kcal).toBe(2400);
    expect(targetFor(h, '2026-12-13')!.kcal).toBe(2650);
    expect(targetFor(targetHistory([t('', 2000)]), '2020-01-01')!.kcal).toBe(2000);
    // старий знімок: один обʼєкт без from_date
    expect(targetFor(targetHistory({ user_id: 'u1', updated_at: '', kcal: 2300, protein: null, fat: null, carbs: null } as never), '2026-12-14')!.kcal).toBe(2300);
    const week = weekSeries(food, '2026-12-14', h);
    expect(week.map((d) => d.target)).toEqual([2400, 2400, 2400, 2400, 2400, 2650, 2650]);
    expect(avgLogged(week)!.target).toBe((2400 + 2650) / 2);
  });
});
