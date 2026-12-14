/**
 * Схема таблиці та примітивні операції з вкладками.
 * Кожна вкладка = одна сутність, перший рядок — заголовки.
 */

var SCHEMA = {
  Users: ['user_id', 'name'],
  Exercises: ['exercise_id', 'user_id', 'name', 'muscles', 'unit', 'per_side', 'video_url', 'active'],
  Program: ['user_id', 'workout', 'order', 'exercise_id', 'plan_sets', 'plan_target', 'plan_text'],
  Sessions: ['session_id', 'user_id', 'date', 'workout', 'notes', 'source', 'created_at'],
  SessionExercises: ['session_id', 'exercise_id', 'order', 'plan_text', 'next_hint'],
  Sets: ['session_id', 'exercise_id', 'set_no', 'weight_kg', 'weight_note', 'value', 'done'],
  BodyWeight: ['user_id', 'date', 'weight_kg', 'updated_at'],
  PushSubs: ['user_id', 'endpoint', 'p256dh', 'auth', 'remind_time', 'last_sent', 'created_at',
    'weigh_off', 'workout_time', 'workout_days', 'workout_gap', 'last_workout_sent'],
  // Їжу записує Claude Project через коннектор Google Sheets; апка лише читає.
  Food: ['entry_id', 'user_id', 'date', 'meal_id', 'meal', 'item', 'grams', 'kcal', 'protein', 'fat', 'carbs', 'note', 'created_at'],
  // Історія цілей: рядок діє з from_date (порожня = з самого початку) до наступного рядка.
  FoodTargets: ['user_id', 'kcal', 'protein', 'fat', 'carbs', 'updated_at', 'from_date'],
  // Особистий довідник продуктів для Claude (апка не читає).
  MyFoods: ['name', 'portion', 'portion_g', 'kcal_100', 'protein_100', 'fat_100', 'carbs_100', 'note']
};

var NUMBER_COLUMNS = ['order', 'plan_sets', 'plan_target', 'set_no', 'weight_kg', 'value', 'workout_gap',
  'grams', 'kcal', 'protein', 'fat', 'carbs', 'portion_g', 'kcal_100', 'protein_100', 'fat_100', 'carbs_100'];
var BOOL_COLUMNS = ['per_side', 'active', 'done', 'weigh_off'];

function db() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function getSheet(name) {
  var sh = db().getSheetByName(name);
  if (!sh) throw new Error('Немає вкладки "' + name + '". Запусти setup().');
  return sh;
}

function withLock(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/** Вкладка -> масив обʼєктів за SCHEMA. */
function readTable(name) {
  var cols = SCHEMA[name];
  var sh = getSheet(name);
  var lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  var values = sh.getRange(2, 1, lastRow - 1, cols.length).getValues();
  return values
    .filter(function (r) { return r.some(function (v) { return v !== '' && v !== null; }); })
    .map(function (r) {
      var o = {};
      cols.forEach(function (c, i) { o[c] = fromCell(c, r[i]); });
      return o;
    });
}

function appendRows(name, rows) {
  if (!rows || !rows.length) return;
  var cols = SCHEMA[name];
  var sh = getSheet(name);
  var start = Math.max(sh.getLastRow(), 1) + 1;
  sh.getRange(start, 1, rows.length, cols.length).setValues(rows.map(function (o) { return toRow(name, o); }));
}

/** Повністю перезаписує дані вкладки (заголовок лишається). */
function writeTable(name, rows) {
  var cols = SCHEMA[name];
  var sh = getSheet(name);
  var lastRow = sh.getLastRow();
  if (lastRow > 1) sh.getRange(2, 1, lastRow - 1, cols.length).clearContent();
  appendRows(name, rows);
}

/** Видаляє рядки, для яких pred(row) === true, і додає newRows. */
function replaceWhere(name, pred, newRows) {
  var kept = readTable(name).filter(function (r) { return !pred(r); });
  writeTable(name, kept.concat(newRows || []));
}

function toRow(name, o) {
  return SCHEMA[name].map(function (c) {
    var v = o[c];
    if (v === undefined || v === null) return '';
    if (BOOL_COLUMNS.indexOf(c) !== -1) return v === true || v === 'TRUE' || v === 'true';
    return v;
  });
}

function fromCell(col, v) {
  if (v instanceof Date) return formatDate(v);
  if (BOOL_COLUMNS.indexOf(col) !== -1) return v === true || String(v).toUpperCase() === 'TRUE';
  if (NUMBER_COLUMNS.indexOf(col) !== -1) {
    if (v === '' || v === null) return null;
    var n = Number(String(v).replace(',', '.'));
    return isNaN(n) ? null : n;
  }
  return v === null ? '' : String(v);
}

function formatDate(d) {
  return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

/** Створює вкладки, заголовки, текстовий формат для текстових колонок (щоб дати не перетворювались). */
function ensureSchema() {
  var ss = db();
  Object.keys(SCHEMA).forEach(function (name) {
    var cols = SCHEMA[name];
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
    cols.forEach(function (c, i) {
      var isText = NUMBER_COLUMNS.indexOf(c) === -1 && BOOL_COLUMNS.indexOf(c) === -1;
      if (isText) sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat('@');
    });
  });
  // прибрати дефолтний порожній аркуш, якщо він є
  ['Sheet1', 'Аркуш1', 'Лист1'].forEach(function (n) {
    var sh = ss.getSheetByName(n);
    if (sh && ss.getSheets().length > 1 && sh.getLastRow() === 0) ss.deleteSheet(sh);
  });
}
