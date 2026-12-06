import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { Bootstrap } from '../api/types';
import { epley, exerciseHistory, exercisesOverview, recentPrs, weeklyVolume } from './progress';

// Реальна історія з тестового знімка старої таблиці, прогнана через бекенд-код.
const require = createRequire(import.meta.url);
const { loadGas } = require('../../../apps-script/test/gas-mock.js');
const tabs = require('../../../apps-script/test/fixtures/legacy-tabs.json');

function bootstrap(): Bootstrap {
  const w = loadGas({ legacyTabs: tabs, props: { API_TOKEN: 't', LEGACY_SPREADSHEET_ID: 'x' } });
  w.ctx.setup();
  w.ctx.importLegacy();
  return w.call({ token: 't', action: 'bootstrap', user_id: 'u1' }).data;
}
const b = bootstrap();
const id = (name: string) => b.exercises.find((e) => e.name === name)!.exercise_id;

describe('epley', () => {
  it('рахує 1ПМ', () => {
    expect(epley(100, 10)).toBeCloseTo(133.33, 1);
    expect(epley(100, 1)).toBe(100);
    expect(epley(0, 20)).toBe(0);
  });
});

describe('exerciseHistory', () => {
  it('румунська тяга: вага росте, рекорди позначено', () => {
    const h = exerciseHistory(b, id('Румунська тяга зі штангою'));
    expect(h.map((p) => p.date)).toEqual(['2026-11-19', '2026-11-23', '2026-11-28', '2026-12-02']);
    expect(h.map((p) => p.top)).toEqual([40, 40, 44, 46]);
    expect(h[3].volume).toBe(2070);
    expect(h[3].total).toBe(45);
    expect(h[0].prs).toEqual([]);
    expect(h[2].prs).toContain('top');
    expect(h[3].prs).toEqual(['top', 'e1rm', 'volume']);
  });

  it('більше повторів з легшою вагою — не рекорд', () => {
    const h = exerciseHistory(b, id('Жим гантелей з підлоги'));
    expect(h.every((p) => p.prs.length === 0)).toBe(true);
  });

  it('вправа з власною вагою: рекорди за повторами', () => {
    const h = exerciseHistory(b, id('Віджимання з ногами на підвищенні'));
    expect(h.map((p) => p.total)).toEqual([59, 72, 76, 79]);
    expect(h[3].prs).toEqual(['total', 'best']);
  });

  it('вправа на час: без тоннажу і 1ПМ', () => {
    const h = exerciseHistory(b, id('Планка'));
    expect(h[0].total).toBe(180);
    expect(h.every((p) => p.volume === 0 && p.e1rm === 0)).toBe(true);
  });
});

describe('exercisesOverview', () => {
  it('усі вправи з історією, у порядку програми', () => {
    const o = exercisesOverview(b);
    expect(o).toHaveLength(17);
    const rdl = o.find((x) => x.exercise.name === 'Румунська тяга зі штангою')!;
    expect(rdl.kind).toBe('weighted');
    expect(rdl.change).toBe(6);
    expect(rdl.lastPrDate).toBe('2026-12-02');
    expect(o.find((x) => x.exercise.name === 'Планка')!.kind).toBe('timed');
  });
});

describe('recentPrs', () => {
  it('по одному найсвіжішому рекорду на вправу', () => {
    const prs = recentPrs(b, '2026-12-06');
    const rdl = prs.find((p) => p.exercise.name === 'Румунська тяга зі штангою')!;
    expect(rdl).toMatchObject({ date: '2026-12-02', metric: 'top', value: 46, previous: 44 });
    expect(prs[0].date >= prs[prs.length - 1].date).toBe(true);
    expect(recentPrs(b, '2027-03-01')).toEqual([]);
  });
});

describe('weeklyVolume', () => {
  it('тоннаж цього і минулого тижня', () => {
    const v = weeklyVolume(b, '2026-12-06');
    expect(v.thisWeek).toBeGreaterThan(0);
    expect(v.lastWeek).toBeGreaterThan(0);
    expect(weeklyVolume(b, '2027-03-01')).toEqual({ thisWeek: 0, lastWeek: 0 });
  });
});
