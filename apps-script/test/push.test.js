const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { loadGas } = require('./gas-mock');

const b64u = (buf) => Buffer.from(buf).toString('base64url');

/** «Пристрій»: ключі підписки як у браузера (P-256 + 16-байтовий auth). */
function device(endpoint = 'https://web.push.apple.com/QGuQyavXutnMH') {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, auth, subscription: { endpoint, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) } } };
}

/** Незалежне розшифрування RFC 8291 засобами Node (сторона браузера). */
function decrypt(body, dev) {
  const buf = Buffer.from(body);
  const salt = buf.subarray(0, 16);
  const idlen = buf[20];
  const asPublic = buf.subarray(21, 21 + idlen);
  const ciphertext = buf.subarray(21 + idlen);
  const secret = dev.ecdh.computeSecret(asPublic);
  const uaPublic = dev.ecdh.getPublicKey();
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', secret, dev.auth, info, 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(ciphertext.subarray(-16));
  const plain = Buffer.concat([d.update(ciphertext.subarray(0, -16)), d.final()]);
  assert.equal(plain[plain.length - 1], 2, 'роздільник останнього запису');
  return JSON.parse(plain.subarray(0, -1).toString('utf8'));
}

/** Перевірка VAPID JWT публічним ключем. */
function verifyVapid(header, endpoint, publicKey) {
  const m = header.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.ok(m, header);
  assert.equal(m[2], publicKey);
  const [h, c, s] = m[1].split('.');
  const pub = Buffer.from(publicKey, 'base64url');
  const key = crypto.createPublicKey({
    key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)) },
    format: 'jwk'
  });
  const ok = crypto.verify('sha256', Buffer.from(h + '.' + c), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
  assert.ok(ok, 'підпис JWT');
  const claims = JSON.parse(Buffer.from(c, 'base64url'));
  assert.equal(claims.aud, new URL(endpoint).origin);
  assert.ok(claims.exp > Date.now() / 1000);
  assert.match(claims.sub, /^https:\/\//);
  return claims;
}

function world(opts = {}) {
  const w = loadGas({ props: {}, ...opts });
  const token = w.ctx.setup();
  const api = (action, params = {}) => w.call({ token, action, ...params });
  return { ...w, api };
}

// 2026-12-07 08:31 за Києвом (UTC+2)
const at = (hm, date = '2026-12-07') => new Date(`${date}T${hm}:00+02:00`);

test('setup генерує VAPID-ключі і ставить тригер один раз', () => {
  const w = world();
  assert.equal(w.api('pushKey').data.publicKey.length, 87); // 65 байт у base64url
  w.ctx.setup();
  assert.deepEqual(w.triggers, ['pushTick']);
});

test('тестовий пуш: шифрування і VAPID сумісні зі стандартом', () => {
  const w = world();
  const dev = device();
  assert.equal(w.api('subscribePush', { user_id: 'u1', subscription: dev.subscription, app_url: 'https://example.github.io/fitness-app/' }).data.remind_time, '08:30');
  w.api('upsertWeight', { user_id: 'u1', date: '2026-12-01', weight_kg: 79.6 });
  const r = w.api('testPush', { user_id: 'u1', endpoint: dev.subscription.endpoint });
  assert.equal(r.ok, true, r.error);
  const f = w.fetches[0];
  assert.equal(f.url, dev.subscription.endpoint);
  assert.equal(f.opts.headers['Content-Encoding'], 'aes128gcm');
  const claims = verifyVapid(f.opts.headers.Authorization, f.url, w.api('pushKey').data.publicKey);
  assert.equal(claims.sub, 'https://example.github.io/fitness-app/');
  const msg = decrypt(f.opts.payload.bytes, dev);
  assert.match(msg.title, /зважитись/);
  assert.match(msg.body, /79\.6 кг/);
  assert.equal(msg.url, './?open=weight');
});

test('нагадування: о 8:30, раз на день, не шле якщо вага вже внесена', () => {
  const w = world();
  const a = device('https://web.push.apple.com/a');
  const b = device('https://fcm.googleapis.com/fcm/send/b');
  w.api('subscribePush', { user_id: 'u1', subscription: a.subscription });
  w.api('subscribePush', { user_id: 'u2', subscription: b.subscription, remind_time: '09:00' });

  assert.equal(w.ctx.sendDueReminders(at('08:25')), 0);
  assert.equal(w.ctx.sendDueReminders(at('08:30')), 1);
  assert.equal(w.fetches[0].url, a.subscription.endpoint);
  decrypt(w.fetches[0].opts.payload.bytes, a);
  assert.equal(w.ctx.sendDueReminders(at('08:35')), 0, 'вдруге того ж дня — ні');

  w.api('upsertWeight', { user_id: 'u2', date: '2026-12-07', weight_kg: 70 });
  assert.equal(w.ctx.sendDueReminders(at('09:05')), 0, 'u2 вже зважився');
  assert.equal(w.fetches.length, 1);

  assert.equal(w.ctx.sendDueReminders(at('08:30', '2026-12-08')), 1, 'наступного дня знову');
});

test('не шле, якщо тригер запізнився більш як на 3 години', () => {
  const w = world();
  w.api('subscribePush', { user_id: 'u1', subscription: device().subscription });
  assert.equal(w.ctx.sendDueReminders(at('12:00')), 0);
  assert.equal(w.ctx.sendDueReminders(at('12:05')), 0);
  assert.equal(w.fetches.length, 0);
});

test('видалена на пристрої підписка (410) прибирається', () => {
  const w = world({ pushStatus: () => 410 });
  w.api('subscribePush', { user_id: 'u1', subscription: device().subscription });
  w.ctx.sendDueReminders(at('08:40'));
  assert.equal(w.ctx.readTable('PushSubs').length, 0);
});

test('валідація підписки і відписка', () => {
  const w = world();
  const dev = device();
  assert.equal(w.api('subscribePush', { user_id: 'u1', subscription: { endpoint: 'http://x' } }).ok, false);
  assert.equal(w.api('subscribePush', { user_id: 'u1', subscription: dev.subscription, remind_time: '25:00' }).ok, false);
  w.api('subscribePush', { user_id: 'u1', subscription: dev.subscription, remind_time: '07:45' });
  w.api('subscribePush', { user_id: 'u1', subscription: dev.subscription, remind_time: '07:50' });
  const rows = w.ctx.readTable('PushSubs');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].remind_time, '07:50');
  w.api('unsubscribePush', { user_id: 'u1', endpoint: dev.subscription.endpoint });
  assert.equal(w.ctx.readTable('PushSubs').length, 0);
  assert.equal(w.api('testPush', { user_id: 'u1', endpoint: dev.subscription.endpoint }).ok, false);
});

// ---------- нагадування про тренування ----------

function trainingWorld() {
  const w = world();
  const ex = w.api('upsertExercise', { user_id: 'u1', exercise: { name: 'Присід', unit: 'reps' } }).data;
  for (const t of ['А', 'Б']) {
    w.api('saveProgram', { user_id: 'u1', workout: t, items: [{ exercise_id: ex.exercise_id, plan_sets: 3, plan_target: 12, plan_text: '3×12' }] });
  }
  const train = (date, workout = 'А') =>
    w.api('saveSession', {
      user_id: 'u1',
      session: { session_id: `s-${date}`, date, workout, notes: '' },
      exercises: [{ exercise_id: ex.exercise_id, order: 1, plan_text: '3×12', next_hint: '', sets: [{ set_no: 1, weight_kg: 20, weight_note: '', value: 12, done: true }] }]
    });
  return { w, train };
}

test('тренування: у обрані дні о заданий час, якщо сьогодні ще не тренувались', () => {
  const { w, train } = trainingWorld();
  const dev = device();
  // 2026-12-07 — понеділок
  const r = w.api('subscribePush', { user_id: 'u1', subscription: dev.subscription, weigh: false, workout: { time: '18:00', days: [1, 3, 5], gap: 0 } });
  assert.equal(r.ok, true, r.error);
  train('2026-12-04', 'А');

  assert.equal(w.ctx.sendDueReminders(at('08:30')), 0, 'вагу вимкнено');
  assert.equal(w.ctx.sendDueReminders(at('17:55')), 0);
  assert.equal(w.ctx.sendDueReminders(at('18:00')), 1);
  const msg = decrypt(w.fetches[0].opts.payload.bytes, dev);
  assert.match(msg.title, /тренуватись/);
  assert.equal(msg.body, 'Останнє тренування А — 3 дні тому. Наступне — Б.');
  assert.equal(msg.url, './?open=workout');
  assert.equal(w.ctx.sendDueReminders(at('18:05')), 0, 'раз на день');

  assert.equal(w.ctx.sendDueReminders(at('18:00', '2026-12-08')), 0, 'вівторок не обрано');
  train('2026-12-09', 'Б');
  assert.equal(w.ctx.sendDueReminders(at('18:00', '2026-12-09')), 0, 'у середу вже потренувались');
});

test('тренування: перерва 3+ дні', () => {
  const { w, train } = trainingWorld();
  w.api('subscribePush', { user_id: 'u1', subscription: device().subscription, weigh: false, workout: { time: '10:00', days: [], gap: 3 } });
  train('2026-12-05');
  assert.equal(w.ctx.sendDueReminders(at('10:00', '2026-12-07')), 0, '2 дні — ще рано');
  assert.equal(w.ctx.sendDueReminders(at('10:00', '2026-12-08')), 1, '3 дні — нагадати');
  assert.equal(w.ctx.sendDueReminders(at('10:00', '2026-12-09')), 1, 'і далі щодня, поки не потренуєшся');
  train('2026-12-10');
  assert.equal(w.ctx.sendDueReminders(at('10:00', '2026-12-10')), 0);
});

test('вага і тренування на одному пристрої — незалежно', () => {
  const { w } = trainingWorld();
  w.api('subscribePush', { user_id: 'u1', subscription: device().subscription, remind_time: '08:30', workout: { time: '08:30', days: [1], gap: 0 } });
  assert.equal(w.ctx.sendDueReminders(at('08:30')), 2);
  assert.deepEqual(w.fetches.map((f) => f.url).length, 2);
  assert.equal(w.ctx.sendDueReminders(at('08:40')), 0);
  const row = w.ctx.readTable('PushSubs')[0];
  assert.equal(row.last_sent, '2026-12-07');
  assert.equal(row.last_workout_sent, '2026-12-07');
});

test('тренування: валідація налаштувань і тестовий пуш', () => {
  const { w } = trainingWorld();
  const dev = device();
  const sub = (workout, extra = {}) => w.api('subscribePush', { user_id: 'u1', subscription: dev.subscription, workout, ...extra });
  assert.equal(sub({ time: '25:00', days: [1] }).ok, false);
  assert.equal(sub({ time: '18:00', days: [0] }).ok, false);
  assert.equal(sub({ time: '18:00', days: [], gap: 0 }).ok, false, 'ні днів, ні перерви');
  assert.equal(sub({ time: '18:00', days: [1], gap: 30 }).ok, false);
  assert.equal(sub(null, { weigh: false }).ok, false, 'нічого не увімкнено');
  assert.deepEqual(sub({ time: '18:00', days: [5, 1, 1], gap: 2 }).data.workout, { time: '18:00', days: [1, 5], gap: 2 });
  const r = w.api('testPush', { user_id: 'u1', endpoint: dev.subscription.endpoint, kind: 'workout' });
  assert.equal(r.ok, true, r.error);
  assert.match(decrypt(w.fetches[0].opts.payload.bytes, dev).body, /Час потренуватись|Наступне — А/);
  // старий клієнт без workout — нагадування про тренування вимикаються, вага лишається
  sub(undefined);
  const row = w.ctx.readTable('PushSubs')[0];
  assert.equal(row.workout_time, '');
  assert.equal(row.weigh_off, false);
});
