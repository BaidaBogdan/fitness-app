import { call, type Config } from '../api/client';

export type PushSupport =
  | { ok: true }
  | { ok: false; reason: 'install' | 'unsupported' | 'denied' };

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** На iPhone пуші доступні лише для апки, доданої на початковий екран (iOS 16.4+). */
export function pushSupport(): PushSupport {
  const has = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (isIos() && !isStandalone()) return { ok: false, reason: 'install' };
  if (!has) return { ok: false, reason: 'unsupported' };
  if (Notification.permission === 'denied') return { ok: false, reason: 'denied' };
  return { ok: true };
}

export interface PushPrefs {
  enabled: boolean;
  time: string;
}

const prefsKey = (userId: string) => `fitness.push.${userId}`;

export function loadPushPrefs(userId: string): PushPrefs {
  try {
    return { enabled: false, time: '08:30', ...JSON.parse(localStorage.getItem(prefsKey(userId)) || '{}') };
  } catch {
    return { enabled: false, time: '08:30' };
  }
}

function savePushPrefs(userId: string, p: PushPrefs) {
  localStorage.setItem(prefsKey(userId), JSON.stringify(p));
}

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

/** Дозвіл → підписка → збереження на сервері. Викликати з обробника тапу (вимога iOS). */
export async function enablePush(cfg: Config, time: string): Promise<PushPrefs> {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Сповіщення не дозволено. Увімкни їх у Параметри → Сповіщення → Fitness.');
  const { publicKey } = await call<{ publicKey: string }>(cfg, 'pushKey');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await call(cfg, 'subscribePush', {
    user_id: cfg.userId,
    subscription: sub.toJSON(),
    remind_time: time,
    app_url: location.origin + location.pathname
  });
  const prefs = { enabled: true, time };
  savePushPrefs(cfg.userId!, prefs);
  return prefs;
}

export async function disablePush(cfg: Config): Promise<PushPrefs> {
  const sub = await currentSubscription();
  if (sub) {
    await call(cfg, 'unsubscribePush', { user_id: cfg.userId, endpoint: sub.endpoint });
    await sub.unsubscribe();
  }
  const prefs = { ...loadPushPrefs(cfg.userId!), enabled: false };
  savePushPrefs(cfg.userId!, prefs);
  return prefs;
}

export async function testPush(cfg: Config): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) throw new Error('Пристрій не підписаний — увімкни нагадування ще раз');
  await call(cfg, 'testPush', { user_id: cfg.userId, endpoint: sub.endpoint });
}
