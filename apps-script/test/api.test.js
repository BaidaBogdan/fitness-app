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
    ['BodyWeight', 'Exercises', 'Program', 'PushSubs', 'SessionExercises', 'Sessions', 'Sets', 'Users']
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
