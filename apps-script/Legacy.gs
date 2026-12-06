/**
 * Міграція старої таблиці (одна вкладка = одне тренування) у нову структуру.
 *
 * Чисті функції (parse*, buildLegacyImport) не залежать від Apps Script —
 * їх тестує Node: `node --test apps-script/test`.
 * importLegacy() — точка входу в Apps Script (запускається вручну з редактора).
 */

// ID старої таблиці не зберігається в коді (репозиторій публічний):
// Налаштування проєкту → Властивості скрипта → LEGACY_SPREADSHEET_ID
var LEGACY_USER_ID = 'u1';

// ---------- парсери ----------

/** "05.11.26" -> "2026-11-05", інакше null */
function parseLegacyTabDate(name) {
  var m = /^\s*(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})\s*$/.exec(String(name));
  if (!m) return null;
  var y = m[3].length === 2 ? '20' + m[3] : m[3];
  return y + '-' + pad2(m[2]) + '-' + pad2(m[1]);
}

/** Латинська A/B -> кирилична А/Б, щоб "A" і "А" були одним шаблоном. */
function normalizeWorkout(s) {
  var t = String(s || '').trim().toUpperCase();
  var map = { A: 'А', B: 'Б', C: 'В' };
  return map[t] || t;
}

/**
 * "3×15" -> {sets:3,target:15,unit:'reps'}
 * "3×45 с" -> {sets:3,target:45,unit:'sec'}
 * "3×10 на ногу" -> per_side
 * "3×(запас 1-2)" -> target null
 */
function parsePlan(text) {
  var raw = String(text || '').trim();
  var res = { sets: null, target: null, unit: 'reps', per_side: false, text: raw };
  var m = /^(\d+)\s*[×xх*]\s*(.*)$/i.exec(raw);
  if (!m) return res;
  res.sets = Number(m[1]);
  var rest = m[2].trim();
  var n = /^(\d+(?:[.,]\d+)?)/.exec(rest);
  if (n) {
    res.target = Number(n[1].replace(',', '.'));
    var after = rest.slice(n[1].length).trim().toLowerCase();
    if (/^(с|сек|секунд\S*|s|sec)(\.|\s|$)/.test(after)) res.unit = 'sec';
  }
  if (/на\s+(ногу|руку|сторону|бік)/i.test(rest)) res.per_side = true;
  return res;
}

/** "26+синя резинка" -> {kg:26, note:"синя резинка"}; "" -> {kg:0, note:""} */
function parseWeight(text) {
  var raw = String(text || '').trim();
  if (!raw) return { kg: 0, note: '' };
  var m = /^(\d+(?:[.,]\d+)?)\s*(?:\+\s*(.*))?$/.exec(raw);
  if (m) return { kg: Number(m[1].replace(',', '.')), note: (m[2] || '').trim() };
  return { kg: 0, note: raw };
}

/**
 * Значення підходу.
 * число -> {value:n, done:true}
 * "/+", ".+", "+" -> виконано без числа (для вправ на час) -> value = ціль плану
 * "" -> null (підхід не записаний)
 */
function parseSetValue(text, planTarget) {
  var raw = String(text == null ? '' : text).trim();
  if (!raw) return null;
  var n = /^(\d+(?:[.,]\d+)?)$/.exec(raw);
  if (n) return { value: Number(n[1].replace(',', '.')), done: true };
  if (/^[./]?\+$/.test(raw)) return { value: planTarget == null ? 0 : planTarget, done: true };
  return null;
}

/** "Ап"/"ап" -> "up", "ez" -> "easy", інше — як є */
function normalizeNextHint(text) {
  var t = String(text || '').trim();
  if (!t) return '';
  var l = t.toLowerCase();
  if (l === 'ап' || l === 'up') return 'up';
  if (l === 'ez' || l === 'easy') return 'easy';
  return t;
}

function cleanVideo(text) {
  var t = String(text || '').trim();
  return /^https?:\/\//i.test(t) ? t : '';
}

// ---------- побудова імпорту ----------

var LEGACY_HEADERS = {
  workout: ['тренування'],
  exercise: ['вправа'],
  muscles: ['мʼязи', "м'язи", 'мязи'],
  weight: ['вага, кг', 'вага'],
  plan: ['план'],
  total: ['всього'],
  next: ['наступний раз'],
  notes: ['нотатки']
};

function indexHeaders(headerRow) {
  var norm = headerRow.map(function (h) { return String(h || '').trim().toLowerCase(); });
  var idx = {};
  Object.keys(LEGACY_HEADERS).forEach(function (key) {
    idx[key] = -1;
    for (var i = 0; i < norm.length; i++) {
      if (LEGACY_HEADERS[key].indexOf(norm[i]) !== -1) { idx[key] = i; break; }
    }
  });
  idx.sets = [];
  norm.forEach(function (h, i) {
    var m = /^п(\d+)$/.exec(h);
    if (m) idx.sets.push({ col: i, n: Number(m[1]) });
  });
  idx.sets.sort(function (a, b) { return a.n - b.n; });
  return idx;
}

/** FNV-1a -> короткий стабільний id (для ідемпотентності імпорту) */
function stableId(prefix, s) {
  var h = 0x811c9dc5;
  var str = String(s);
  for (var i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return prefix + ('0000000' + h.toString(16)).slice(-8);
}

function exerciseKey(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * tabs: [{name:"05.11.26", values: string[][]}]
 * Повертає рядки для нових вкладок + звіт.
 */
function buildLegacyImport(tabs, userId) {
  var exercises = {};      // key -> exercise row
  var exerciseLastSeen = {}; // key -> date (щоб брати найсвіжіші метадані)
  var sessions = [];
  var sessionExercises = [];
  var sets = [];
  var latestByWorkout = {}; // workout -> {date, items:[{exercise_id, plan}]}
  var report = { tabs: 0, skippedTabs: [], sessions: 0, sets: 0, totalsChecked: 0, totalsMismatch: [] };

  var sorted = tabs
    .map(function (t) { return { name: t.name, date: parseLegacyTabDate(t.name), values: t.values }; })
    .filter(function (t) {
      if (!t.date) report.skippedTabs.push(t.name);
      return !!t.date;
    })
    .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });

  sorted.forEach(function (tab) {
    report.tabs++;
    if (!tab.values || tab.values.length < 2) return;
    var h = indexHeaders(tab.values[0]);
    var rows = tab.values.slice(1).filter(function (r) {
      return h.exercise >= 0 && String(r[h.exercise] || '').trim();
    });
    if (!rows.length) return;

    // одна вкладка може містити кілька шаблонів — групуємо по workout
    var byWorkout = {};
    rows.forEach(function (r) {
      var w = normalizeWorkout(h.workout >= 0 ? r[h.workout] : '') || '?';
      (byWorkout[w] = byWorkout[w] || []).push(r);
    });

    Object.keys(byWorkout).forEach(function (workout) {
      var sessionId = 's_' + userId + '_' + tab.date + '_' + stableId('', workout);
      sessions.push({
        session_id: sessionId, user_id: userId, date: tab.date, workout: workout,
        notes: '', source: 'legacy:' + tab.name, created_at: tab.date
      });
      report.sessions++;
      var items = [];

      byWorkout[workout].forEach(function (r, order) {
        var name = String(r[h.exercise]).trim();
        var key = exerciseKey(name);
        var plan = parsePlan(h.plan >= 0 ? r[h.plan] : '');
        var exId = stableId('e_', userId + '|' + key);

        var meta = {
          exercise_id: exId, user_id: userId, name: name,
          muscles: h.muscles >= 0 ? String(r[h.muscles] || '').trim() : '',
          unit: plan.unit, per_side: plan.per_side,
          video_url: h.notes >= 0 ? cleanVideo(r[h.notes]) : '',
          active: true
        };
        if (!exercises[key] || exerciseLastSeen[key] <= tab.date) {
          if (exercises[key] && !meta.video_url) meta.video_url = exercises[key].video_url;
          exercises[key] = meta;
          exerciseLastSeen[key] = tab.date;
        }

        var w = parseWeight(h.weight >= 0 ? r[h.weight] : '');
        sessionExercises.push({
          session_id: sessionId, exercise_id: exId, order: order + 1,
          plan_text: plan.text,
          next_hint: h.next >= 0 ? normalizeNextHint(r[h.next]) : ''
        });
        items.push({ exercise_id: exId, plan: plan });

        var repsSum = 0;
        h.sets.forEach(function (s) {
          var v = parseSetValue(r[s.col], plan.target);
          if (!v) return;
          sets.push({
            session_id: sessionId, exercise_id: exId, set_no: s.n,
            weight_kg: w.kg, weight_note: w.note, value: v.value, done: v.done
          });
          report.sets++;
          if (plan.unit === 'reps') repsSum += v.value;
        });

        if (plan.unit === 'reps' && h.total >= 0) {
          var total = Number(String(r[h.total] || '').trim());
          if (!isNaN(total) && String(r[h.total]).trim() !== '') {
            report.totalsChecked++;
            if (total !== repsSum) {
              report.totalsMismatch.push(tab.name + ' / ' + name + ': Всього=' + total + ', сума=' + repsSum);
            }
          }
        }
      });

      if (!latestByWorkout[workout] || latestByWorkout[workout].date <= tab.date) {
        latestByWorkout[workout] = { date: tab.date, items: items };
      }
    });
  });

  // Програма = склад і порядок вправ з останнього тренування кожного шаблону
  var program = [];
  Object.keys(latestByWorkout).sort().forEach(function (workout) {
    latestByWorkout[workout].items.forEach(function (it, i) {
      program.push({
        user_id: userId, workout: workout, order: i + 1, exercise_id: it.exercise_id,
        plan_sets: it.plan.sets, plan_target: it.plan.target, plan_text: it.plan.text
      });
    });
  });

  var exerciseRows = Object.keys(exercises).map(function (k) { return exercises[k]; });
  report.exercises = exerciseRows.length;
  report.programRows = program.length;

  return {
    exercises: exerciseRows,
    program: program,
    sessions: sessions,
    sessionExercises: sessionExercises,
    sets: sets,
    report: report
  };
}

function pad2(n) { return ('0' + Number(n)).slice(-2); }

// ---------- Apps Script entry point ----------

/**
 * Запускати вручну з редактора Apps Script.
 * Ідемпотентно: сесії з тими ж session_id пропускаються,
 * вправи/програма з тими ж id не дублюються.
 */
function importLegacy() {
  var legacyId = PropertiesService.getScriptProperties().getProperty('LEGACY_SPREADSHEET_ID');
  if (!legacyId) throw new Error('Додай властивість скрипта LEGACY_SPREADSHEET_ID (ID старої таблиці з її URL)');
  var legacy = SpreadsheetApp.openById(legacyId);
  var tabs = legacy.getSheets().map(function (sh) {
    return { name: sh.getName(), values: sh.getDataRange().getDisplayValues() };
  });
  var data = buildLegacyImport(tabs, LEGACY_USER_ID);

  withLock(function () {
    var existingSessions = {};
    readTable('Sessions').forEach(function (s) { existingSessions[s.session_id] = true; });
    var newSessionIds = {};
    var newSessions = data.sessions.filter(function (s) {
      if (existingSessions[s.session_id]) return false;
      newSessionIds[s.session_id] = true;
      return true;
    });
    appendRows('Sessions', newSessions);
    appendRows('SessionExercises', data.sessionExercises.filter(function (r) { return newSessionIds[r.session_id]; }));
    appendRows('Sets', data.sets.filter(function (r) { return newSessionIds[r.session_id]; }));

    var existingEx = {};
    readTable('Exercises').forEach(function (e) { existingEx[e.exercise_id] = true; });
    appendRows('Exercises', data.exercises.filter(function (e) { return !existingEx[e.exercise_id]; }));

    var hasProgram = readTable('Program').some(function (p) { return p.user_id === LEGACY_USER_ID; });
    if (!hasProgram) appendRows('Program', data.program);

    data.report.inserted = { sessions: newSessions.length, programWritten: !hasProgram };
  });

  Logger.log(JSON.stringify(data.report, null, 2));
  return data.report;
}

if (typeof module !== 'undefined') {
  module.exports = {
    parseLegacyTabDate: parseLegacyTabDate, normalizeWorkout: normalizeWorkout,
    parsePlan: parsePlan, parseWeight: parseWeight, parseSetValue: parseSetValue,
    normalizeNextHint: normalizeNextHint, indexHeaders: indexHeaders,
    stableId: stableId, buildLegacyImport: buildLegacyImport
  };
}
