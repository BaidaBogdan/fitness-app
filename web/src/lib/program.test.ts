import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { Bootstrap } from '../api/types';
import { applyOp } from '../api/outbox';
import { defaultEntry, moveItem, nextTemplateName, pickerGroups, planText, templateEntries, templateNames, templatesWith } from './program';
import { addToDraft, buildDraft, draftFromSession, missingFromTemplate } from './workout';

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

describe('planText', () => {
  it('генерує текст', () => {
    expect(planText('', 3, 12, 'reps')).toBe('3×12');
    expect(planText('', 3, 45, 'sec')).toBe('3×45 с');
    expect(planText('', 3, 10, 'reps', true)).toBe('3×10 на сторону');
    expect(planText('', 3, null, 'reps')).toBe('3 підх.');
    expect(planText('3×12', null, 12, 'reps')).toBe('');
  });
  it('зберігає хвіст старого тексту', () => {
    expect(planText('3×10 на ногу', 4, 12, 'reps', true)).toBe('4×12 на ногу');
    expect(planText('3×45 с', 3, 60, 'sec')).toBe('3×60 с');
    expect(planText('3×12 (запас 1-2)', 4, 10, 'reps')).toBe('4×10 (запас 1-2)');
  });
  it('зміна типу на секунди', () => expect(planText('3×12', 3, 12, 'sec')).toBe('3×12 с'));
  it('зміна типу на повтори', () => expect(planText('3×45 с', 3, 45, 'reps')).toBe('3×45'));
});

describe('шаблони', () => {
  it('назви і склад з реальних даних', () => {
    expect(templateNames(b)).toEqual(['А', 'Б']);
    const a = templateEntries(b, 'А');
    expect(a.length).toBeGreaterThan(3);
    expect(templatesWith(b, ex('Розгинання на трицепс з-за голови').exercise_id)).toEqual(['А', 'Б']);
  });
  it('наступна літера', () => {
    expect(nextTemplateName(['А', 'Б'])).toBe('В');
    expect(nextTemplateName([])).toBe('А');
    expect(nextTemplateName(['А', 'В'])).toBe('Б');
  });
  it('moveItem', () => {
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moveItem([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
  });
  it('типовий план', () => {
    expect(defaultEntry({ exercise_id: 'x', unit: 'sec', per_side: false })).toMatchObject({ plan_sets: 3, plan_target: 30, plan_text: '3×30 с' });
  });
});

describe('операції черги', () => {
  it('saveProgram переставляє і перенумеровує', () => {
    const a = templateEntries(b, 'А');
    const next = applyOp(b, { kind: 'saveProgram', workout: 'А', items: moveItem(a, 0, 1) }, 'u1');
    const got = templateEntries(next, 'А');
    expect(got.map((e) => e.exercise_id)).toEqual([a[1], a[0], ...a.slice(2)].map((e) => e.exercise_id));
    expect(next.program.filter((p) => p.workout === 'А').map((p) => p.order).sort((x, y) => x - y)).toEqual(a.map((_, i) => i + 1));
    expect(templateEntries(next, 'Б')).toEqual(templateEntries(b, 'Б'));
  });
  it('порожній шаблон зникає', () => {
    const next = applyOp(b, { kind: 'saveProgram', workout: 'Б', items: [] }, 'u1');
    expect(templateNames(next)).toEqual(['А']);
  });
  it('upsertExercise додає і змінює', () => {
    const add = applyOp(b, { kind: 'upsertExercise', exercise: { exercise_id: 'e_new', name: 'Присід', muscles: '', unit: 'reps', per_side: false, video_url: '', active: true } }, 'u1');
    expect(add.exercises.length).toBe(b.exercises.length + 1);
    const rdl = ex('Румунська тяга зі штангою');
    const off = applyOp(b, { kind: 'upsertExercise', exercise: { ...rdl, active: false } }, 'u1');
    expect(off.exercises.find((e) => e.exercise_id === rdl.exercise_id)!.active).toBe(false);
    expect(off.exercises.length).toBe(b.exercises.length);
  });
});

describe('вибір вправи', () => {
  it('підказані спершу, вимкнені і вже додані — ні', () => {
    const rdl = ex('Румунська тяга зі штангою');
    const ham = ex('Хаммери');
    const list = b.exercises.map((e) => (e.exercise_id === ham.exercise_id ? { ...e, active: false } : e));
    const g = pickerGroups(list, new Set([b.exercises[0].exercise_id]), [rdl.exercise_id, ham.exercise_id]);
    expect(g.suggested.map((e) => e.name)).toEqual([rdl.name]);
    expect(g.rest.some((e) => e.exercise_id === rdl.exercise_id || e.exercise_id === ham.exercise_id || e.exercise_id === b.exercises[0].exercise_id)).toBe(false);
  });
});

describe('додавання вправи в тренування', () => {
  it('у новому тренуванні: з минулою вагою і планом шаблону', () => {
    const d = buildDraft(b, 'А', '2026-12-07', 's_new');
    const removed = d.exercises[0].exercise_id;
    const cut = { ...d, exercises: d.exercises.slice(1) };
    expect(missingFromTemplate(b, cut)).toEqual([removed]);
    const back = addToDraft(b, cut, removed);
    const added = back.exercises[back.exercises.length - 1];
    expect(added).toMatchObject({ exercise_id: removed, added: true, plan_text: d.exercises[0].plan_text });
    expect(added.sets.map((s) => s.weight_kg)).toEqual(d.exercises[0].sets.map((s) => s.weight_kg));
    expect(addToDraft(b, back, removed)).toBe(back);
  });
  it('у збереженому: пропущена вправа, без врахування самого тренування', () => {
    const s = [...b.sessions].sort((x, y) => (x.date < y.date ? 1 : -1))[0];
    const d = draftFromSession(b, s.session_id)!;
    const offTemplate = b.exercises.find((e) => !b.program.some((p) => p.workout === s.workout && p.exercise_id === e.exercise_id) && !d.exercises.some((x) => x.exercise_id === e.exercise_id))!;
    const next = addToDraft(b, d, offTemplate.exercise_id);
    const added = next.exercises[next.exercises.length - 1];
    expect(added.plan_text).toBe('');
    expect(added.sets.every((x) => !x.done && x.value === '')).toBe(true);
  });
});
