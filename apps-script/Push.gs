/**
 * Пуш-нагадування (Web Push, працює на iPhone для апки з початкового екрана, iOS 16.4+).
 *
 * Тригер раз на 5 хв (ставить setup()) викликає pushTick(). Для кожної підписки (= пристрою):
 * - про зважування: настав remind_time і сьогодні ще не надсилали — якщо вагу за сьогодні не внесено;
 * - про тренування: настав workout_time і сьогодні ще не надсилали — якщо сьогодні тренування
 *   ще не було, а сьогодні обраний день (workout_days, ISO 1=пн…7=нд) або від останнього
 *   тренування минуло ≥ workout_gap днів.
 * Шифрування і підпис — WebPush.gs (згенерований файл).
 */

var REMIND_DEFAULT = '08:30';
var REMIND_WINDOW_MIN = 180; // якщо тригер «проспав» довше — сьогодні вже не нагадуємо

// ---------- API ----------

function actionPushKey() {
  return { publicKey: vapidKeys().publicKey };
}

/**
 * { user_id, subscription: {endpoint, keys:{p256dh, auth}}, remind_time?, weigh?, workout?, app_url? }
 * weigh: false — без нагадувань про вагу (за замовчуванням увімкнено).
 * workout: { time: 'ГГ:ХХ', days: [1..7], gap: 0..14 } або null — без нагадувань про тренування.
 */
function actionSubscribePush(req) {
  var user = requireUser(req.user_id);
  var sub = req.subscription || {};
  var endpoint = requireString(sub.endpoint, 'subscription.endpoint');
  if (!/^https:\/\//.test(endpoint)) throw new ApiError('Некоректний endpoint');
  var keys = sub.keys || {};
  var p256dh = requireString(keys.p256dh, 'subscription.keys.p256dh');
  var auth = requireString(keys.auth, 'subscription.keys.auth');
  var time = str(req.remind_time) || REMIND_DEFAULT;
  if (!isHm(time)) throw new ApiError('Час має бути у форматі ГГ:ХХ');
  var weighOff = req.weigh === false;
  var workout = parseWorkoutPrefs(req.workout);
  if (weighOff && !workout) throw new ApiError('Немає жодного нагадування — відпишись замість цього');
  if (/^https:\/\//.test(str(req.app_url))) {
    var props = PropertiesService.getScriptProperties();
    if (!props.getProperty('VAPID_SUBJECT')) props.setProperty('VAPID_SUBJECT', str(req.app_url));
  }
  return withLock(function () {
    var existing = readTable('PushSubs').filter(function (r) { return r.endpoint === endpoint; })[0];
    var same = existing && existing.user_id === user.user_id;
    var row = {
      user_id: user.user_id, endpoint: endpoint, p256dh: p256dh, auth: auth, remind_time: time,
      // зміна часу на пізніший сьогодні — нехай ще спрацює сьогодні
      last_sent: same && existing.remind_time === time ? existing.last_sent : '',
      created_at: existing ? existing.created_at : nowIso(),
      weigh_off: weighOff,
      workout_time: workout ? workout.time : '',
      workout_days: workout ? workout.days.join(',') : '',
      workout_gap: workout ? workout.gap : '',
      last_workout_sent: same && workout && existing.workout_time === workout.time ? existing.last_workout_sent : ''
    };
    replaceWhere('PushSubs', function (r) { return r.endpoint === endpoint; }, [row]);
    return { remind_time: time, weigh: !weighOff, workout: workout };
  });
}

function actionUnsubscribePush(req) {
  requireUser(req.user_id);
  var endpoint = requireString(req.endpoint, 'endpoint');
  return withLock(function () {
    replaceWhere('PushSubs', function (r) { return r.endpoint === endpoint && r.user_id === req.user_id; }, []);
    return { deleted: true };
  });
}

/** Надіслати тестове нагадування на цей пристрій зараз. */
function actionTestPush(req) {
  var user = requireUser(req.user_id);
  var endpoint = requireString(req.endpoint, 'endpoint');
  var sub = readTable('PushSubs').filter(function (r) { return r.endpoint === endpoint && r.user_id === user.user_id; })[0];
  if (!sub) throw new ApiError('Цей пристрій не підписаний на нагадування');
  var today = todayStr(new Date());
  var payload = req.kind === 'workout' ? workoutPayload(user.user_id, today, true) : reminderPayload(user.user_id, today, true);
  var code = sendPush(sub, payload);
  if (code >= 400) throw new ApiError('Сервіс пушів відповів ' + code);
  return { status: code };
}

// ---------- тригер ----------

function pushTick() {
  return sendDueReminders(new Date());
}

/** Розсилає нагадування, час яких настав. Повертає к-сть надісланих. */
function sendDueReminders(now) {
  var subs = readTable('PushSubs');
  if (!subs.length) return 0;
  var today = todayStr(now);
  var hm = Utilities.formatDate(now, Session.getScriptTimeZone(), 'HH:mm');
  var weighDue = subs.filter(function (s) {
    return !s.weigh_off && s.last_sent !== today && hm >= (s.remind_time || REMIND_DEFAULT);
  });
  var workoutDue = subs.filter(function (s) {
    return isHm(s.workout_time) && s.last_workout_sent !== today && hm >= s.workout_time;
  });
  if (!weighDue.length && !workoutDue.length) return 0;

  var sent = 0;
  var gone = {};
  var weighDone = {};
  var workoutDone = {};
  var deliver = function (s, payload) {
    var code = sendPush(s, payload);
    if (code === 404 || code === 410) gone[s.endpoint] = true; // підписку видалено на пристрої
    else if (code < 400) sent++;
    else console.warn('push ' + code + ' для ' + s.user_id);
  };

  if (weighDue.length) {
    var weighed = {};
    readTable('BodyWeight').forEach(function (w) { if (w.date === today) weighed[w.user_id] = true; });
    weighDue.forEach(function (s) {
      weighDone[s.endpoint] = true;
      if (weighed[s.user_id]) return;
      if (minutes(hm) - minutes(s.remind_time || REMIND_DEFAULT) > REMIND_WINDOW_MIN) return;
      deliver(s, reminderPayload(s.user_id, today, false));
    });
  }

  if (workoutDue.length) {
    var lastDate = {};
    readTable('Sessions').forEach(function (x) {
      if (x.date <= today && (!lastDate[x.user_id] || x.date > lastDate[x.user_id])) lastDate[x.user_id] = x.date;
    });
    var dow = isoWeekday(today);
    workoutDue.forEach(function (s) {
      workoutDone[s.endpoint] = true;
      if (gone[s.endpoint]) return;
      if (minutes(hm) - minutes(s.workout_time) > REMIND_WINDOW_MIN) return;
      if (!workoutReminderNeeded(s, lastDate[s.user_id] || '', today, dow)) return;
      deliver(s, workoutPayload(s.user_id, today, false));
    });
  }

  withLock(function () {
    var rows = readTable('PushSubs')
      .filter(function (r) { return !gone[r.endpoint]; })
      .map(function (r) {
        if (weighDone[r.endpoint]) r.last_sent = today;
        if (workoutDone[r.endpoint]) r.last_workout_sent = today;
        return r;
      });
    writeTable('PushSubs', rows);
  });
  return sent;
}

/** Чи нагадувати про тренування: сьогодні ще не тренувались, і день обраний або перерва затяглась. */
function workoutReminderNeeded(sub, lastDate, today, dow) {
  if (lastDate === today) return false;
  var days = String(sub.workout_days || '').split(',').filter(Boolean).map(Number);
  if (days.indexOf(dow) !== -1) return true;
  var gap = Number(sub.workout_gap) || 0;
  return gap > 0 && (!lastDate || daysBetween(lastDate, today) >= gap);
}

/** Ставить тригер pushTick раз на 5 хв (якщо його ще немає). */
function ensurePushTrigger() {
  var exists = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'pushTick'; });
  if (!exists) ScriptApp.newTrigger('pushTick').timeBased().everyMinutes(5).create();
  return !exists;
}

// ---------- відправка ----------

function reminderPayload(userId, today, isTest) {
  var last = readTable('BodyWeight')
    .filter(function (w) { return w.user_id === userId && w.date < today; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; })[0];
  var body = 'Внеси сьогоднішню вагу.';
  if (last) body = 'Останнє: ' + Number(last.weight_kg).toFixed(1) + ' кг. ' + body;
  return {
    title: isTest ? 'Тест: час зважитись ⚖️' : 'Час зважитись ⚖️',
    body: body,
    tag: 'weigh-in',
    url: './?open=weight'
  };
}

function workoutPayload(userId, today, isTest) {
  var sessions = readTable('Sessions')
    .filter(function (x) { return x.user_id === userId && x.date <= today; })
    .sort(function (a, b) { return a.date + a.created_at < b.date + b.created_at ? -1 : 1; });
  var last = sessions[sessions.length - 1];
  var templates = [];
  readTable('Program').forEach(function (p) {
    if (p.user_id === userId && templates.indexOf(p.workout) === -1) templates.push(p.workout);
  });
  templates.sort(function (a, b) { return a.localeCompare(b, 'uk'); });
  var next = templates[0] || '';
  if (last && templates.length) next = templates[(templates.indexOf(last.workout) + 1) % templates.length];

  var parts = [];
  if (last) {
    var n = daysBetween(last.date, today);
    parts.push('Останнє тренування' + (last.workout ? ' ' + last.workout : '') + ' — ' + (n === 0 ? 'сьогодні' : n === 1 ? 'вчора' : n + ' ' + daysWord(n) + ' тому') + '.');
  }
  parts.push(next ? 'Наступне — ' + next + '.' : 'Час потренуватись.');
  return {
    title: isTest ? 'Тест: час тренуватись 💪' : 'Час тренуватись 💪',
    body: parts.join(' '),
    tag: 'workout',
    url: './?open=workout'
  };
}

/** Шле пуш на підписку. Повертає HTTP-код сервісу пушів. */
function sendPush(sub, payload) {
  var keys = vapidKeys();
  var subject = PropertiesService.getScriptProperties().getProperty('VAPID_SUBJECT') || 'https://github.com/';
  var body = WebPush.encrypt(JSON.stringify(payload), sub.p256dh, sub.auth, randomBytes);
  var res = UrlFetchApp.fetch(sub.endpoint, {
    method: 'post',
    contentType: 'application/octet-stream',
    headers: {
      Authorization: WebPush.vapidAuthorization(sub.endpoint, subject, keys, Date.now() / 1000),
      'Content-Encoding': 'aes128gcm',
      TTL: '14400',
      Urgency: 'high'
    },
    payload: Utilities.newBlob(toSignedBytes(body), 'application/octet-stream'),
    muteHttpExceptions: true
  });
  return res.getResponseCode();
}

/** VAPID-ключі у властивостях скрипта; створюються при першому зверненні. */
function vapidKeys() {
  var props = PropertiesService.getScriptProperties();
  var pub = props.getProperty('VAPID_PUBLIC_KEY');
  var priv = props.getProperty('VAPID_PRIVATE_KEY');
  if (pub && priv) return { publicKey: pub, privateKey: priv };
  var k = WebPush.generateVapidKeys(randomBytes);
  props.setProperty('VAPID_PUBLIC_KEY', k.publicKey);
  props.setProperty('VAPID_PRIVATE_KEY', k.privateKey);
  return k;
}

/** Криптовипадкові байти: SHA-256 від випадкових UUID (Java SecureRandom). */
function randomBytes(n) {
  var out = new Uint8Array(n);
  var filled = 0;
  while (filled < n) {
    var seed = Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid() + Date.now() + Math.random();
    var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed);
    for (var i = 0; i < d.length && filled < n; i++) out[filled++] = d[i] & 255;
  }
  return out;
}

function toSignedBytes(u8) {
  var out = new Array(u8.length);
  for (var i = 0; i < u8.length; i++) out[i] = u8[i] > 127 ? u8[i] - 256 : u8[i];
  return out;
}

function todayStr(d) {
  return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function isHm(v) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
}

/** { time, days, gap } з запиту → нормалізовано; null — нагадування вимкнено. */
function parseWorkoutPrefs(w) {
  if (!w) return null;
  var time = str(w.time);
  if (!isHm(time)) throw new ApiError('Час нагадування про тренування має бути у форматі ГГ:ХХ');
  var days = (Array.isArray(w.days) ? w.days : []).map(Number);
  if (days.some(function (d) { return !(d >= 1 && d <= 7 && d === Math.floor(d)); })) throw new ApiError('Дні тижня — числа 1…7');
  days = days.filter(function (d, i) { return days.indexOf(d) === i; }).sort();
  var gap = Number(w.gap) || 0;
  if (!(gap >= 0 && gap <= 14 && gap === Math.floor(gap))) throw new ApiError('Перерва — від 0 до 14 днів');
  if (!days.length && !gap) throw new ApiError('Обери дні тижня або перерву');
  return { time: time, days: days, gap: gap };
}

/** 'yyyy-MM-dd' → 1 (пн) … 7 (нд). */
function isoWeekday(date) {
  var d = new Date(date + 'T12:00:00Z').getUTCDay();
  return d === 0 ? 7 : d;
}

function daysBetween(from, to) {
  return Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86400000);
}

function daysWord(n) {
  var m10 = n % 10;
  var m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'день';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'дні';
  return 'днів';
}

function minutes(hm) {
  var p = String(hm).split(':');
  return Number(p[0]) * 60 + Number(p[1]);
}
