/**
 * FitnessApp API (Google Apps Script Web App).
 *
 * Усі запити — POST з тілом JSON і Content-Type: text/plain (без CORS preflight):
 *   { "token": "...", "action": "bootstrap", ...params }
 * Відповідь: { "ok": true, "data": ... } або { "ok": false, "error": "..." }
 */

var ACTIONS = {
  users: actionUsers,
  bootstrap: actionBootstrap,
  saveSession: actionSaveSession,
  deleteSession: actionDeleteSession,
  upsertWeight: actionUpsertWeight,
  deleteWeight: actionDeleteWeight,
  upsertExercise: actionUpsertExercise,
  upsertFoodTargets: actionUpsertFoodTargets,
  saveProgram: actionSaveProgram,
  pushKey: actionPushKey,
  subscribePush: actionSubscribePush,
  unsubscribePush: actionUnsubscribePush,
  testPush: actionTestPush
};

// ---------- entry points ----------

function doGet() {
  return json({ ok: true, data: { service: 'fitness-api', version: 1 } });
}

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    checkToken(req.token);
    var fn = ACTIONS[req.action];
    if (!fn) throw new ApiError('Невідома дія: ' + req.action);
    return json({ ok: true, data: fn(req) });
  } catch (err) {
    return json({ ok: false, error: err instanceof ApiError ? err.message : 'Помилка сервера: ' + err.message });
  }
}

/** Запустити з редактора (і після оновлення коду): вкладки, юзери, токен, ключі й тригер нагадувань. */
function setup() {
  ensureSchema();
  if (!readTable('Users').length) {
    appendRows('Users', [{ user_id: 'u1', name: 'Юзер 1' }, { user_id: 'u2', name: 'Юзер 2' }]);
  }
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('API_TOKEN');
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '');
    props.setProperty('API_TOKEN', token);
  }
  vapidKeys();
  ensurePushTrigger();
  Logger.log('Готово. API_TOKEN: ' + token);
  return token;
}

// ---------- actions ----------

function actionUsers() {
  return readTable('Users');
}

function actionBootstrap(req) {
  var user = requireUser(req.user_id);
  var mine = function (r) { return r.user_id === user.user_id; };
  var sessions = readTable('Sessions').filter(mine);
  var ids = {};
  sessions.forEach(function (s) { ids[s.session_id] = true; });
  var inMine = function (r) { return ids[r.session_id]; };
  var foodSince = formatDate(new Date(Date.now() - FOOD_DAYS * 86400000));
  return {
    user: user,
    exercises: readTable('Exercises').filter(mine),
    program: readTable('Program').filter(mine),
    sessions: sessions,
    sessionExercises: readTable('SessionExercises').filter(inMine),
    sets: readTable('Sets').filter(inMine),
    bodyWeight: readTable('BodyWeight').filter(mine),
    food: readTable('Food').filter(function (r) { return mine(r) && r.date >= foodSince; }),
    foodTargets: readTable('FoodTargets').filter(mine).sort(function (a, b) {
      return a.from_date < b.from_date ? -1 : a.from_date > b.from_date ? 1 : 0;
    })
  };
}

var FOOD_DAYS = 60;

/**
 * Створює або повністю замінює тренування.
 * session_id генерує клієнт (для офлайн-черги та ідемпотентних повторів).
 * { user_id, session: {session_id, date, workout, notes}, exercises: [{exercise_id, order, plan_text, next_hint, sets:[{set_no, weight_kg, weight_note, value, done}]}] }
 */
function actionSaveSession(req) {
  var user = requireUser(req.user_id);
  var s = req.session || {};
  var sessionId = requireString(s.session_id, 'session.session_id');
  var date = requireDate(s.date, 'session.date');
  var workout = requireString(s.workout, 'session.workout');
  var items = Array.isArray(req.exercises) ? req.exercises : [];

  return withLock(function () {
    var existing = readTable('Sessions').filter(function (r) { return r.session_id === sessionId; })[0];
    if (existing && existing.user_id !== user.user_id) throw new ApiError('Чуже тренування');

    var myEx = {};
    readTable('Exercises').forEach(function (e) { if (e.user_id === user.user_id) myEx[e.exercise_id] = true; });

    var seRows = [];
    var setRows = [];
    items.forEach(function (it, i) {
      var exId = requireString(it.exercise_id, 'exercise_id');
      if (!myEx[exId]) throw new ApiError('Невідома вправа: ' + exId);
      seRows.push({
        session_id: sessionId, exercise_id: exId, order: num(it.order, i + 1),
        plan_text: str(it.plan_text), next_hint: str(it.next_hint)
      });
      (it.sets || []).forEach(function (st, j) {
        setRows.push({
          session_id: sessionId, exercise_id: exId, set_no: num(st.set_no, j + 1),
          weight_kg: num(st.weight_kg, 0), weight_note: str(st.weight_note),
          value: num(st.value, 0), done: st.done !== false
        });
      });
    });

    var sessionRow = {
      session_id: sessionId, user_id: user.user_id, date: date, workout: workout,
      notes: str(s.notes), source: existing ? existing.source : 'app',
      created_at: existing ? existing.created_at : nowIso()
    };
    var sameSession = function (r) { return r.session_id === sessionId; };
    replaceWhere('Sessions', sameSession, [sessionRow]);
    replaceWhere('SessionExercises', sameSession, seRows);
    replaceWhere('Sets', sameSession, setRows);
    return { session_id: sessionId, sets: setRows.length };
  });
}

function actionDeleteSession(req) {
  var user = requireUser(req.user_id);
  var sessionId = requireString(req.session_id, 'session_id');
  return withLock(function () {
    var s = readTable('Sessions').filter(function (r) { return r.session_id === sessionId; })[0];
    if (!s) return { deleted: false };
    if (s.user_id !== user.user_id) throw new ApiError('Чуже тренування');
    var same = function (r) { return r.session_id === sessionId; };
    replaceWhere('Sessions', same, []);
    replaceWhere('SessionExercises', same, []);
    replaceWhere('Sets', same, []);
    return { deleted: true };
  });
}

function actionUpsertWeight(req) {
  var user = requireUser(req.user_id);
  var date = requireDate(req.date, 'date');
  var kg = Number(req.weight_kg);
  if (!(kg > 20 && kg < 400)) throw new ApiError('Некоректна вага: ' + req.weight_kg);
  return withLock(function () {
    var row = { user_id: user.user_id, date: date, weight_kg: kg, updated_at: nowIso() };
    replaceWhere('BodyWeight', function (r) { return r.user_id === user.user_id && r.date === date; }, [row]);
    return row;
  });
}

function actionDeleteWeight(req) {
  var user = requireUser(req.user_id);
  var date = requireDate(req.date, 'date');
  return withLock(function () {
    replaceWhere('BodyWeight', function (r) { return r.user_id === user.user_id && r.date === date; }, []);
    return { deleted: true };
  });
}

/**
 * Ціль харчування на день, що діє з from_date (за замовчуванням — з сьогодні) до наступної.
 * { user_id, kcal, protein, fat, carbs, from_date? }
 */
function actionUpsertFoodTargets(req) {
  var user = requireUser(req.user_id);
  var kcal = Number(req.kcal);
  if (!(kcal >= 500 && kcal <= 10000)) throw new ApiError('Некоректна ціль ккал: ' + req.kcal);
  var macro = function (v, field) {
    if (v === '' || v === null || v === undefined) return null;
    var n = Number(v);
    if (!(n >= 0 && n <= 1000)) throw new ApiError('Некоректне поле ' + field + ': ' + v);
    return n;
  };
  var row = {
    user_id: user.user_id, kcal: kcal, protein: macro(req.protein, 'protein'),
    fat: macro(req.fat, 'fat'), carbs: macro(req.carbs, 'carbs'), updated_at: nowIso(),
    from_date: req.from_date ? requireDate(req.from_date, 'from_date') : formatDate(new Date())
  };
  return withLock(function () {
    replaceWhere('FoodTargets', function (r) { return r.user_id === user.user_id && r.from_date === row.from_date; }, [row]);
    return row;
  });
}

/** { user_id, exercise: {exercise_id?, name, muscles, unit, per_side, video_url, active} } */
function actionUpsertExercise(req) {
  var user = requireUser(req.user_id);
  var e = req.exercise || {};
  var name = requireString(e.name, 'exercise.name');
  var unit = e.unit === 'sec' ? 'sec' : 'reps';
  return withLock(function () {
    var all = readTable('Exercises');
    var id = e.exercise_id ? String(e.exercise_id) : 'e_' + Utilities.getUuid().slice(0, 8);
    var existing = all.filter(function (r) { return r.exercise_id === id; })[0];
    if (existing && existing.user_id !== user.user_id) throw new ApiError('Чужа вправа');
    var row = {
      exercise_id: id, user_id: user.user_id, name: name, muscles: str(e.muscles),
      unit: unit, per_side: !!e.per_side, video_url: str(e.video_url), active: e.active !== false
    };
    replaceWhere('Exercises', function (r) { return r.exercise_id === id; }, [row]);
    return row;
  });
}

/** Замінює склад шаблону. { user_id, workout, items: [{exercise_id, plan_sets, plan_target, plan_text}] } */
function actionSaveProgram(req) {
  var user = requireUser(req.user_id);
  var workout = requireString(req.workout, 'workout');
  if (workout.length > 20) throw new ApiError('Задовга назва шаблону');
  var items = Array.isArray(req.items) ? req.items : [];
  return withLock(function () {
    var myEx = {};
    readTable('Exercises').forEach(function (e) { if (e.user_id === user.user_id) myEx[e.exercise_id] = true; });
    var rows = items.map(function (it, i) {
      var exId = requireString(it.exercise_id, 'exercise_id');
      if (!myEx[exId]) throw new ApiError('Невідома вправа: ' + exId);
      return {
        user_id: user.user_id, workout: workout, order: i + 1, exercise_id: exId,
        plan_sets: numOrNull(it.plan_sets), plan_target: numOrNull(it.plan_target), plan_text: str(it.plan_text)
      };
    });
    replaceWhere('Program', function (r) { return r.user_id === user.user_id && r.workout === workout; }, rows);
    return { workout: workout, items: rows.length };
  });
}

// ---------- helpers ----------

function ApiError(message) {
  this.message = message;
}
ApiError.prototype = Object.create(Error.prototype);

function checkToken(token) {
  var expected = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
  if (!expected || token !== expected) throw new ApiError('Невірний токен');
}

function requireUser(userId) {
  var u = readTable('Users').filter(function (r) { return r.user_id === userId; })[0];
  if (!u) throw new ApiError('Невідомий юзер: ' + userId);
  return u;
}

function requireString(v, field) {
  var s = str(v);
  if (!s) throw new ApiError('Потрібне поле ' + field);
  return s;
}

function requireDate(v, field) {
  var s = str(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new ApiError('Поле ' + field + ' має бути у форматі YYYY-MM-DD');
  return s;
}

function str(v) { return v === undefined || v === null ? '' : String(v).trim(); }
function num(v, dflt) { var n = Number(v); return v === '' || v === null || v === undefined || isNaN(n) ? dflt : n; }
function numOrNull(v) { return num(v, null); }
function nowIso() { return new Date().toISOString(); }

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
