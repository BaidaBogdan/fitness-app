import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { Bootstrap } from '../api/types';
import { autoUpHint, buildDraft, draftFromSession, draftToPayload, formatSets, lastPerformance, parsePlan, recentPerformances, sessionStats, shouldGoUp } from './workout';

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
const ex = (name: string) => b.exercises.find((e) => e.name === name)!;

describe('lastPerformance', () => {
  it('бере найсвіжіше тренування з вправою', () => {
    const rdl = lastPerformance(b, ex('Румунська тяга зі штангою').exercise_id)!;
    expect(rdl.date).toBe('2026-12-02');
    expect(rdl.sets.map((s) => s.weight_kg)).toEqual([46, 46, 46]);
  });

  it('враховує обмеження по даті', () => {
    const rdl = lastPerformance(b, ex('Румунська тяга зі штангою').exercise_id, { before: '2026-11-25' })!;
    expect(rdl.date).toBe('2026-11-23');
    expect(rdl.sets[0].weight_kg).toBe(40);
  });

  it('вправа з обох шаблонів', () => {
    const tri = lastPerformance(b, ex('Розгинання на трицепс з-за голови').exercise_id)!;
    expect(tri.date).toBe('2026-12-02');
  });
});

describe('shouldGoUp', () => {
  const last = (values: number[], next_hint = '') => ({
    session_id: 's', date: '2026-12-01', plan_text: '', next_hint,
    sets: values.map((value) => ({ weight_kg: 20, weight_note: '', value }))
  });
  it('лише явне "up" з минулого разу', () => expect(shouldGoUp(last([5], 'up'))).toBe(true));
  it('виконаний план без позначки — ні', () => expect(shouldGoUp(last([15, 15, 15]))).toBe(false));
  it('вперше — ні', () => expect(shouldGoUp(null)).toBe(false));
  it('реальні дані: хаммери 30.11 з позначкою Ап', () => {
    const l = lastPerformance(b, ex('Хаммери').exercise_id)!;
    expect(l.next_hint).toBe('up');
    expect(shouldGoUp(l)).toBe(true);
  });
});

describe('parsePlan', () => {
  it('повтори, секунди, на ногу', () => {
    expect(parsePlan('3×15')).toEqual({ sets: 3, target: 15 });
    expect(parsePlan('3×45 с')).toEqual({ sets: 3, target: 45 });
    expect(parsePlan('4x10 на ногу')).toEqual({ sets: 4, target: 10 });
  });
  it('без цілі — null', () => {
    expect(parsePlan('3 підх.')).toBeNull();
    expect(parsePlan('')).toBeNull();
  });
});

describe('autoUpHint', () => {
  const perf = (weight: number, values: number[], plan_text = '3×12', next_hint = '') => ({
    session_id: 's', date: '2026-12-01', plan_text, next_hint,
    sets: values.map((value) => ({ weight_kg: weight, weight_note: '', value }))
  });
  const noPlan = { plan_sets: null, plan_target: null };

  it('план виконано двічі на тій самій вазі → +2.5 кг', () => {
    expect(autoUpHint([perf(20, [12, 12, 12]), perf(20, [12, 13, 12])], noPlan, 'reps')).toEqual({ kind: 'weight', from: 20, to: 22.5, step: 2.5 });
  });
  it('легкі гантелі → +1 кг', () => {
    expect(autoUpHint([perf(6, [12, 12, 12]), perf(6, [12, 12, 12])], noPlan, 'reps')).toMatchObject({ to: 7, step: 1 });
  });
  it('лише один раз — ні', () => {
    expect(autoUpHint([perf(20, [12, 12, 12])], noPlan, 'reps')).toBeNull();
    expect(autoUpHint([perf(20, [12, 12, 12]), perf(20, [12, 11, 10])], noPlan, 'reps')).toBeNull();
  });
  it('недобрані підходи — ні', () => {
    expect(autoUpHint([perf(20, [12, 12]), perf(20, [12, 12, 12])], noPlan, 'reps')).toBeNull();
  });
  it('вагу вже підняли — ні', () => {
    expect(autoUpHint([perf(22.5, [12, 12, 12]), perf(20, [12, 12, 12])], noPlan, 'reps')).toBeNull();
  });
  it('без ваги — більше повторів; на час — довше', () => {
    expect(autoUpHint([perf(0, [15, 15, 15], '3×15'), perf(0, [15, 15, 15], '3×15')], noPlan, 'reps')).toEqual({ kind: 'reps' });
    expect(autoUpHint([perf(0, [45, 50, 45], '3×45 с'), perf(0, [45, 45, 45], '3×45 с')], noPlan, 'sec')).toEqual({ kind: 'sec' });
  });
  it('план із шаблону, якщо в історії тексту немає', () => {
    const fb = { plan_sets: 3, plan_target: 10 };
    expect(autoUpHint([perf(30, [10, 10, 10], ''), perf(30, [10, 10, 10], '')], fb, 'reps')).toMatchObject({ to: 32.5 });
    expect(autoUpHint([perf(30, [10, 10, 10], ''), perf(30, [10, 10, 10], '')], noPlan, 'reps')).toBeNull();
  });
  it('recentPerformances: найсвіжіше першим', () => {
    const r = recentPerformances(b, ex('Румунська тяга зі штангою').exercise_id, {}, 2);
    expect(r).toHaveLength(2);
    expect(r[0].date > r[1].date).toBe(true);
  });
});

describe('buildDraft', () => {
  it('порядок програми, вага з минулого разу, повтори порожні', () => {
    const d = buildDraft(b, 'Б', '2026-12-06', 'new1');
    expect(d.exercises).toHaveLength(9);
    expect(d.exercises[0].exercise_id).toBe(ex('Румунська тяга зі штангою').exercise_id);
    expect(d.exercises[0].sets).toHaveLength(3);
    expect(d.exercises[0].sets[0]).toEqual({ weight_kg: '46', value: '', done: false });
    // підходів більше за план, якщо минулого разу було більше (біцепс: план 2×15, робили 3)
    const biceps = d.exercises.find((e) => e.exercise_id === ex('Згинання на біцепс').exercise_id)!;
    expect(biceps.plan_sets).toBe(2);
    expect(biceps.sets).toHaveLength(3);
  });

  it('резинка переноситься в примітку', () => {
    const d = buildDraft(b, 'А', '2026-12-06', 'new2');
    const goblet = d.exercises.find((e) => e.exercise_id === ex('Гобліт-присід').exercise_id)!;
    expect(goblet.weight_note).toBe('легша green резинка');
  });
});

describe('draftToPayload / draftFromSession', () => {
  it('у запит ідуть лише виконані підходи, з перенумерацією', () => {
    const d = buildDraft(b, 'Б', '2026-12-06', 'new3');
    d.exercises[0].sets[0] = { weight_kg: '48', value: '15', done: true };
    d.exercises[0].sets[1] = { weight_kg: '48', value: '14', done: false };
    d.exercises[0].sets[2] = { weight_kg: '48,5', value: '12', done: true };
    d.exercises[1].next_hint = 'up';
    const p = draftToPayload(d);
    expect(p.exercises).toHaveLength(2);
    expect(p.exercises[0].sets.map((s) => [s.set_no, s.weight_kg, s.value])).toEqual([[1, 48, 15], [2, 48.5, 12]]);
    expect(p.exercises[1]).toMatchObject({ order: 2, next_hint: 'up', sets: [] });
  });

  it('збережене тренування відкривається для редагування як є', () => {
    const s = b.sessions.find((x) => x.date === '2026-11-30')!;
    const d = draftFromSession(b, s.session_id)!;
    expect(d.existing).toBe(true);
    expect(d.workout).toBe('А');
    expect(d.exercises).toHaveLength(9);
    const payload = draftToPayload(d);
    const total = payload.exercises.reduce((n, e) => n + e.sets.length, 0);
    expect(total).toBe(b.sets.filter((x) => x.session_id === s.session_id).length);
  });
});

describe('підсумки', () => {
  it('sessionStats: повтори й тоннаж без вправ на час', () => {
    const s = b.sessions.find((x) => x.date === '2026-12-02')!;
    const st = sessionStats(b, s.session_id);
    expect(st.exercises).toBe(9);
    expect(st.sets).toBe(27);
    expect(st.reps).toBe(45 + 30 + 79 + 45 + 45 + 45 + 34 + 80 + 65);
  });
  it('formatSets', () => {
    expect(formatSets([{ weight_kg: 20, value: 15 }, { weight_kg: 20, value: 12 }], 'reps')).toBe('20 кг · 15/12');
    expect(formatSets([{ weight_kg: 0, value: 30 }], 'reps')).toBe('30');
    expect(formatSets([{ weight_kg: 20, value: 45 }], 'sec')).toBe('20 кг · 45 с');
  });
});
