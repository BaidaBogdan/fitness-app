const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGas } = require('./gas-mock');
const tabs = require('./fixtures/legacy-tabs.json');

function setupWorld() {
  const w = loadGas({ legacyTabs: tabs, props: { LEGACY_SPREADSHEET_ID: 'legacy' } });
  const token = w.ctx.setup();
  const api = (action, params = {}) => w.call({ token, action, ...params });
  return { ...w, token, api };
}

test('setup створює вкладки, юзерів і токен; повторний запуск нічого не дублює', () => {
  const w = setupWorld();
  assert.ok(w.token.length >= 32);
  assert.deepEqual(
    w.active.getSheets().map((s) => s.getName()).sort(),
    ['BodyWeight', 'Exercises', 'Food', 'FoodTargets', 'MyFoods', 'Program', 'PushSubs', 'SessionExercises', 'Sessions', 'Sets', 'Users']
  );
  assert.equal(w.ctx.setup(), w.token);
  assert.equal(w.api('users').data.length, 2);
});

test('доступ без токена заборонено', () => {
  const w = setupWorld();
  const r = w.call({ token: 'wrong', action: 'users' });
  assert.equal(r.ok, false);
  assert.match(r.error, /токен/);
});

test('importLegacy переносить історію і ідемпотентний', () => {
  const w = setupWorld();
  const rep = w.ctx.importLegacy();
  assert.equal(rep.inserted.sessions, 8);
  assert.equal(rep.inserted.programWritten, true);

  const rep2 = w.ctx.importLegacy();
  assert.equal(rep2.inserted.sessions, 0);
  assert.equal(rep2.inserted.programWritten, false);

  const b = w.api('bootstrap', { user_id: 'u1' }).data;
  assert.equal(b.sessions.length, 8);
  assert.equal(b.sets.length, 213);
  assert.equal(b.exercises.length, 17);
  assert.equal(b.program.length, 18);
  assert.equal(typeof b.sets[0].weight_kg, 'number');
  assert.equal(b.sets[0].done, true);

  // другий юзер — порожній
  const b2 = w.api('bootstrap', { user_id: 'u2' }).data;
  assert.equal(b2.sessions.length, 0);
  assert.equal(b2.exercises.length, 0);
});

test('вага тіла: upsert по даті, валідація, видалення', () => {
  const w = setupWorld();
  assert.equal(w.api('upsertWeight', { user_id: 'u1', date: '2026-12-06', weight_kg: 80.4 }).ok, true);
  assert.equal(w.api('upsertWeight', { user_id: 'u1', date: '2026-12-06', weight_kg: 80.1 }).ok, true);
  assert.equal(w.api('upsertWeight', { user_id: 'u2', date: '2026-12-06', weight_kg: 60 }).ok, true);
  let bw = w.api('bootstrap', { user_id: 'u1' }).data.bodyWeight;
  assert.equal(bw.length, 1);
  assert.equal(bw[0].weight_kg, 80.1);

  assert.equal(w.api('upsertWeight', { user_id: 'u1', date: '06.12.2026', weight_kg: 80 }).ok, false);
  assert.equal(w.api('upsertWeight', { user_id: 'u1', date: '2026-12-07', weight_kg: 'abc' }).ok, false);
  assert.equal(w.api('upsertWeight', { user_id: 'u3', date: '2026-12-07', weight_kg: 80 }).ok, false);

  w.api('deleteWeight', { user_id: 'u1', date: '2026-12-06' });
  bw = w.api('bootstrap', { user_id: 'u1' }).data.bodyWeight;
  assert.equal(bw.length, 0);
  assert.equal(w.api('bootstrap', { user_id: 'u2' }).data.bodyWeight.length, 1);
});

test('тренування: збереження, повторне збереження замінює, чужі вправи заборонені, видалення', () => {
  const w = setupWorld();
  w.ctx.importLegacy();
  const ex = w.api('upsertExercise', { user_id: 'u2', exercise: { name: 'Присід', unit: 'reps' } }).data;
  assert.match(ex.exercise_id, /^e_/);
  assert.equal(w.api('saveProgram', { user_id: 'u2', workout: 'А', items: [{ exercise_id: ex.exercise_id, plan_sets: 3, plan_target: 12, plan_text: '3×12' }] }).ok, true);

  const payload = {
    user_id: 'u2',
    session: { session_id: 'client-1', date: '2026-12-06', workout: 'А' },
    exercises: [{ exercise_id: ex.exercise_id, plan_text: '3×12', sets: [
      { weight_kg: 40, value: 12 }, { weight_kg: 40, value: 12 }, { weight_kg: 40, value: 10 }
    ] }]
  };
  assert.deepEqual(w.api('saveSession', payload).data, { session_id: 'client-1', sets: 3 });

  // повтор (наприклад, з офлайн-черги) з виправленням — не дублює
  payload.exercises[0].sets[2].value = 11;
  w.api('saveSession', payload);
  let b = w.api('bootstrap', { user_id: 'u2' }).data;
  assert.equal(b.sessions.length, 1);
  assert.equal(b.sets.length, 3);
  assert.equal(b.sets[2].value, 11);
  assert.equal(b.sets[2].set_no, 3);
  assert.equal(b.program.length, 1);

  // u2 не може писати вправу u1
  const u1ex = w.api('bootstrap', { user_id: 'u1' }).data.exercises[0];
  const bad = w.api('saveSession', { ...payload, session: { ...payload.session, session_id: 'client-2' }, exercises: [{ exercise_id: u1ex.exercise_id, sets: [] }] });
  assert.equal(bad.ok, false);
  // і не може перезаписати чуже тренування
  const u1s = w.api('bootstrap', { user_id: 'u1' }).data.sessions[0];
  assert.equal(w.api('deleteSession', { user_id: 'u2', session_id: u1s.session_id }).ok, false);

  // дані u1 не зачеплені
  assert.equal(w.api('bootstrap', { user_id: 'u1' }).data.sets.length, 213);

  assert.equal(w.api('deleteSession', { user_id: 'u2', session_id: 'client-1' }).data.deleted, true);
  b = w.api('bootstrap', { user_id: 'u2' }).data;
  assert.equal(b.sessions.length, 0);
  assert.equal(b.sets.length, 0);
});

test('невідома дія', () => {
  const w = setupWorld();
  assert.match(w.api('nope').error, /Невідома дія/);
});

test('їжа: bootstrap віддає рядки юзера за 60 днів, числа з комою, порожні рядки пропускає', () => {
  const w = setupWorld();
  const sh = w.active.getSheetByName('Food');
  const today = w.ctx.formatDate(new Date());
  const old = w.ctx.formatDate(new Date(Date.now() - 90 * 86400000));
  // так рядки пише Claude через коннектор: числа можуть бути рядками з комою
  sh.data.push(['f1', 'u1', today, today + '-snidanok', 'Сніданок', '3 яйця', '150', '215', '19', '14,5', '1', '', '']);
  sh.data.push(['', '', '', '', '', '', '', '', '', '', '', '', '']); // очищений рядок
  sh.data.push(['f2', 'u1', old, old + '-obid', 'Обід', 'Суп', 300, 200, 10, 5, 20, '', '']);
  sh.data.push(['f3', 'u2', today, today + '-obid', 'Обід', 'Салат', 200, 150, 3, 10, 8, '', '']);
  const b = w.api('bootstrap', { user_id: 'u1' }).data;
  assert.equal(b.food.length, 1);
  assert.equal(b.food[0].fat, 14.5);
  assert.equal(b.food[0].kcal, 215);
  assert.deepEqual(b.foodTargets, []);
});

test('цілі харчування: історія по датах, upsert у межах дати, валідація', () => {
  const w = setupWorld();
  assert.equal(w.api('upsertFoodTargets', { user_id: 'u1', kcal: 2650, protein: 165, fat: 85, carbs: 305, from_date: '2026-12-13' }).ok, true);
  assert.equal(w.api('upsertFoodTargets', { user_id: 'u1', kcal: 2300, protein: 160, fat: 80, carbs: 230, from_date: '2026-12-01' }).ok, true);
  assert.equal(w.api('upsertFoodTargets', { user_id: 'u1', kcal: 2400, protein: 165, fat: '', carbs: 255, from_date: '2026-12-01' }).ok, true);
  let t = w.api('bootstrap', { user_id: 'u1' }).data.foodTargets;
  assert.deepEqual(t.map((r) => [r.from_date, r.kcal, r.fat]), [['2026-12-01', 2400, null], ['2026-12-13', 2650, 85]]);
  assert.equal(w.active.getSheetByName('FoodTargets').getLastRow(), 3);
  // без дати — з сьогодні
  w.api('upsertFoodTargets', { user_id: 'u1', kcal: 2700 });
  t = w.api('bootstrap', { user_id: 'u1' }).data.foodTargets;
  assert.equal(t[t.length - 1].from_date, w.ctx.formatDate(new Date()));
  assert.equal(w.api('upsertFoodTargets', { user_id: 'u1', kcal: 2000, from_date: '13.12.2026' }).ok, false);
  assert.equal(w.api('upsertFoodTargets', { user_id: 'u1', kcal: 'abc' }).ok, false);
  assert.equal(w.api('upsertFoodTargets', { user_id: 'u1', kcal: 2000, protein: -5 }).ok, false);
  assert.deepEqual(w.api('bootstrap', { user_id: 'u2' }).data.foodTargets, []);
});
