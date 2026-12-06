/**
 * Пуш-нагадування про зважування (Web Push, працює на iPhone для апки з початкового екрана, iOS 16.4+).
 *
 * Тригер раз на 5 хв (ставить setup()) викликає pushTick(): кожній підписці, у якої настав
 * час remind_time (за часовим поясом скрипта) і сьогодні ще не надсилали, шле пуш —
 * якщо юзер ще не вніс вагу за сьогодні.
 * Шифрування і підпис — WebPush.gs (згенерований файл).
 */

var REMIND_DEFAULT = '08:30';
var REMIND_WINDOW_MIN = 180; // якщо тригер «проспав» довше — сьогодні вже не нагадуємо

// ---------- API ----------

function actionPushKey() {
  return { publicKey: vapidKeys().publicKey };
}

/** { user_id, subscription: {endpoint, keys:{p256dh, auth}}, remind_time?, app_url? } */
function actionSubscribePush(req) {
  var user = requireUser(req.user_id);
  var sub = req.subscription || {};
  var endpoint = requireString(sub.endpoint, 'subscription.endpoint');
  if (!/^https:\/\//.test(endpoint)) throw new ApiError('Некоректний endpoint');
  var keys = sub.keys || {};
  var p256dh = requireString(keys.p256dh, 'subscription.keys.p256dh');
  var auth = requireString(keys.auth, 'subscription.keys.auth');
  var time = str(req.remind_time) || REMIND_DEFAULT;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new ApiError('Час має бути у форматі ГГ:ХХ');
  if (/^https:\/\//.test(str(req.app_url))) {
    var props = PropertiesService.getScriptProperties();
    if (!props.getProperty('VAPID_SUBJECT')) props.setProperty('VAPID_SUBJECT', str(req.app_url));
  }
  return withLock(function () {
    var existing = readTable('PushSubs').filter(function (r) { return r.endpoint === endpoint; })[0];
    var row = {
      user_id: user.user_id, endpoint: endpoint, p256dh: p256dh, auth: auth, remind_time: time,
      // зміна часу на пізніший сьогодні — нехай ще спрацює сьогодні
      last_sent: existing && existing.user_id === user.user_id && existing.remind_time === time ? existing.last_sent : '',
      created_at: existing ? existing.created_at : nowIso()
    };
    replaceWhere('PushSubs', function (r) { return r.endpoint === endpoint; }, [row]);
    return { remind_time: time };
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
  var code = sendPush(sub, reminderPayload(user.user_id, todayStr(new Date()), true));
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
  var due = subs.filter(function (s) {
    return s.last_sent !== today && hm >= (s.remind_time || REMIND_DEFAULT);
  });
  if (!due.length) return 0;

  var weighed = {};
  readTable('BodyWeight').forEach(function (w) { if (w.date === today) weighed[w.user_id] = true; });

  var sent = 0;
  var gone = {};
  var done = {};
  due.forEach(function (s) {
    done[s.endpoint] = true;
    if (weighed[s.user_id]) return;
    if (minutes(hm) - minutes(s.remind_time || REMIND_DEFAULT) > REMIND_WINDOW_MIN) return;
    var code = sendPush(s, reminderPayload(s.user_id, today, false));
    if (code === 404 || code === 410) gone[s.endpoint] = true; // підписку видалено на пристрої
    else if (code < 400) sent++;
    else console.warn('push ' + code + ' для ' + s.user_id);
  });

  withLock(function () {
    var rows = readTable('PushSubs')
      .filter(function (r) { return !gone[r.endpoint]; })
      .map(function (r) {
        if (done[r.endpoint]) r.last_sent = today;
        return r;
      });
    writeTable('PushSubs', rows);
  });
  return sent;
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

function minutes(hm) {
  var p = String(hm).split(':');
  return Number(p[0]) * 60 + Number(p[1]);
}
