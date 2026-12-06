const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const L = require('../Legacy.gs');
const tabs = require('./fixtures/legacy-tabs.json');

test('parseLegacyTabDate', () => {
  assert.equal(L.parseLegacyTabDate('05.11.26'), '2026-11-05');
  assert.equal(L.parseLegacyTabDate('1.2.2027'), '2027-02-01');
  assert.equal(L.parseLegacyTabDate('Аркуш1'), null);
});

test('normalizeWorkout: латинська A == кирилична А', () => {
  assert.equal(L.normalizeWorkout('A'), 'А');
  assert.equal(L.normalizeWorkout(' а '), 'А');
  assert.equal(L.normalizeWorkout('Б'), 'Б');
});

test('parsePlan', () => {
  assert.deepEqual(L.parsePlan('3×15'), { sets: 3, target: 15, unit: 'reps', per_side: false, text: '3×15' });
  assert.equal(L.parsePlan('3×45 с').unit, 'sec');
  assert.equal(L.parsePlan('3×45 с').target, 45);
  assert.equal(L.parsePlan('3×60 сек').unit, 'sec');
  assert.equal(L.parsePlan('3×10 на ногу').per_side, true);
  assert.equal(L.parsePlan('3×12 на руку').per_side, true);
  const amrap = L.parsePlan('3×(запас 1-2)');
  assert.equal(amrap.sets, 3);
  assert.equal(amrap.target, null);
  assert.equal(L.parsePlan('').sets, null);
});

test('parseWeight', () => {
  assert.deepEqual(L.parseWeight('26+синя резинка'), { kg: 26, note: 'синя резинка' });
  assert.deepEqual(L.parseWeight('20+ green резинка'), { kg: 20, note: 'green резинка' });
  assert.deepEqual(L.parseWeight('46'), { kg: 46, note: '' });
  assert.deepEqual(L.parseWeight('12,5'), { kg: 12.5, note: '' });
  assert.deepEqual(L.parseWeight(''), { kg: 0, note: '' });
});

test('parseSetValue', () => {
  assert.deepEqual(L.parseSetValue('15', 15), { value: 15, done: true });
  assert.deepEqual(L.parseSetValue('/+', 45), { value: 45, done: true });
  assert.deepEqual(L.parseSetValue('.+', 60), { value: 60, done: true });
  assert.equal(L.parseSetValue('', 15), null);
});

test('normalizeNextHint', () => {
  assert.equal(L.normalizeNextHint('Ап '), 'up');
  assert.equal(L.normalizeNextHint('ап'), 'up');
  assert.equal(L.normalizeNextHint('ez'), 'easy');
  assert.equal(L.normalizeNextHint(''), '');
});

test('indexHeaders знаходить колонки за назвою при різному порядку', () => {
  const a = L.indexHeaders(['Тренування', 'Вправа', 'План', 'Мʼязи ', 'Вага, кг', 'П1', 'П2', 'П3', 'Всього']);
  const b = L.indexHeaders(['Тренування', 'Вправа', 'Мʼязи ', 'Вага, кг', 'План', 'П1', 'П2', 'П3', 'Всього']);
  assert.equal(a.plan, 2);
  assert.equal(b.plan, 4);
  assert.equal(a.muscles, 3);
  assert.deepEqual(b.sets.map((s) => s.n), [1, 2, 3]);
});

test('buildLegacyImport на реальній історії', () => {
  const r = L.buildLegacyImport(tabs, 'u1');
  const rep = r.report;

  assert.equal(rep.tabs, 8);
  assert.equal(rep.sessions, 8);
  assert.deepEqual(rep.skippedTabs, []);
  // "Всього" в старій таблиці має збігатися з сумою підходів
  assert.deepEqual(rep.totalsMismatch, []);
  assert.ok(rep.totalsChecked > 50);

  // Трицепс з-за голови є і в А, і в Б — але це одна вправа
  const tri = r.exercises.filter((e) => e.name === 'Розгинання на трицепс з-за голови');
  assert.equal(tri.length, 1);

  // Латинська "A" не створила окремого шаблону
  assert.deepEqual([...new Set(r.sessions.map((s) => s.workout))].sort(), ['А', 'Б']);

  // Програма: 9 вправ у кожному шаблоні
  assert.equal(r.program.filter((p) => p.workout === 'А').length, 9);
  assert.equal(r.program.filter((p) => p.workout === 'Б').length, 9);

  // Свіжий план для румунської тяги (3×12 -> 3×15)
  const rdl = r.exercises.find((e) => e.name === 'Румунська тяга зі штангою');
  const rdlProg = r.program.find((p) => p.exercise_id === rdl.exercise_id);
  assert.equal(rdlProg.plan_text, '3×15');

  // Вправи на час
  const plank = r.exercises.find((e) => e.name === 'Планка');
  assert.equal(plank.unit, 'sec');
  assert.equal(plank.video_url, '');

  // Вага з резинкою
  const s0511 = r.sessions.find((s) => s.date === '2026-11-05');
  const goblet = r.exercises.find((e) => e.name === 'Гобліт-присід');
  const gs = r.sets.filter((x) => x.session_id === s0511.session_id && x.exercise_id === goblet.exercise_id);
  assert.equal(gs.length, 3);
  assert.equal(gs[0].weight_kg, 26);
  assert.equal(gs[0].weight_note, 'синя резинка');

  // Детермінованість (ідемпотентність id)
  const again = L.buildLegacyImport(tabs, 'u1');
  assert.deepEqual(again.sessions.map((s) => s.session_id), r.sessions.map((s) => s.session_id));

  console.log(JSON.stringify(rep));
});
