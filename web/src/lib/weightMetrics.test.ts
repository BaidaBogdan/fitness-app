import { describe, expect, it } from 'vitest';
import { addDays, weekStart } from './dates';
import { rolling7, summarize, weeklyStats, type WeightEntry } from './weightMetrics';

const e = (date: string, weight_kg: number): WeightEntry => ({ date, weight_kg });

describe('dates', () => {
  it('weekStart — понеділок', () => {
    expect(weekStart('2026-12-06')).toBe('2026-11-30'); // нд
    expect(weekStart('2026-11-30')).toBe('2026-11-30'); // пн
    expect(weekStart('2026-12-01')).toBe('2026-11-30');
  });
  it('addDays через межу місяця/року', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('weeklyStats', () => {
  it('групує пн–нд і рахує середню з пропусками', () => {
    const w = weeklyStats([e('2026-11-30', 80), e('2026-12-02', 81), e('2026-12-06', 79), e('2026-12-07', 78)]);
    expect(w).toEqual([
      { weekStart: '2026-11-30', avg: 80, count: 3, min: 79, max: 81 },
      { weekStart: '2026-12-07', avg: 78, count: 1, min: 78, max: 78 }
    ]);
  });
});

describe('rolling7', () => {
  it('вікно 7 календарних днів, не 7 записів', () => {
    const r = rolling7([e('2026-12-01', 80), e('2026-12-02', 82), e('2026-12-08', 70), e('2026-12-09', 72)]);
    expect(r.map((p) => p.rolling)).toEqual([80, 81, 76, 71]);
  });
  it('не залежить від порядку на вході', () => {
    const r = rolling7([e('2026-12-02', 82), e('2026-12-01', 80)]);
    expect(r.map((p) => p.date)).toEqual(['2026-12-01', '2026-12-02']);
  });
});

describe('summarize', () => {
  it('порожньо', () => {
    const s = summarize([], '2026-12-06');
    expect(s.latest).toBeNull();
    expect(s.weekDelta).toBeNull();
  });

  it('тижнева дельта, від старту, мін/макс, пропуски', () => {
    const data = [
      e('2026-11-23', 82), e('2026-11-25', 81.5), e('2026-11-29', 81), // тиждень 23.11: 81.5
      e('2026-11-30', 81), e('2026-12-02', 80.5), e('2026-12-06', 80) // тиждень 30.11: 80.5
    ];
    const s = summarize(data, '2026-12-06');
    expect(s.latest).toEqual(e('2026-12-06', 80));
    expect(s.todayLogged).toBe(true);
    expect(s.thisWeek?.avg).toBe(80.5);
    expect(s.lastWeek?.avg).toBe(81.5);
    expect(s.weekDelta).toBe(-1);
    expect(s.weekDeltaPct).toBe(-1.23);
    expect(s.sinceStart).toBe(-2);
    expect(s.min?.weight_kg).toBe(80);
    expect(s.max?.date).toBe('2026-11-23');
    // від 23.11 до 06.12 = 14 днів, записів 6
    expect(s.daysTrackedLast30).toBe(6);
    expect(s.missedLast30).toBe(8);
  });

  it('ігнорує майбутні дати і рахує, що сьогодні не зважувався', () => {
    const s = summarize([e('2026-12-05', 80), e('2026-12-10', 70)], '2026-12-06');
    expect(s.latest?.date).toBe('2026-12-05');
    expect(s.todayLogged).toBe(false);
    expect(s.lastWeek).toBeNull();
    expect(s.weekDelta).toBeNull();
  });
});
