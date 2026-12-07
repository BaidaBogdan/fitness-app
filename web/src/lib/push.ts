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

export interface WorkoutReminder {
  enabled: boolean;
  time: string;
  /** ISO-дні тижня: 1 = пн … 7 = нд */
  days: number[];
  /** нагадати, якщо від останнього тренування минуло стільки днів (0 — ні) */
  gap: number;
}

export interface PushPrefs {
  /** нагадування про зважування */
  enabled: boolean;
  time: string;
  workout: WorkoutReminder;
}

const DEFAULTS: PushPrefs = {
  enabled: false,
  time: '08:30',
  workout: { enabled: false, time: '18:00', days: [], gap: 3 }
};

const prefsKey = (userId: string) => `fitness.push.${userId}`;

export function loadPushPrefs(userId: string): PushPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(prefsKey(userId)) || '{}') as Partial<PushPrefs>;
    return { ...DEFAULTS, ...saved, workout: { ...DEFAULTS.workout, ...saved.workout } };
  } catch {
    return DEFAULTS;
  }
}

function savePushPrefs(userId: string, p: PushPrefs) {
  localStorage.setItem(prefsKey(userId), JSON.stringify(p));
}

/** Помилка в налаштуваннях тренування, через яку їх не можна ввімкнути. */
export function workoutPrefsError(w: WorkoutReminder): string {
  return w.enabled && !w.days.length && !w.gap ? 'Обери дні тижня або перерву' : '';
}

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

/**
 * Застосовує налаштування: обидва вимкнено → відписка; інакше дозвіл → підписка → збереження на сервері.
 * Перше ввімкнення викликати з обробника тапу (вимога iOS).
 */
export async function applyPushPrefs(cfg: Config, next: PushPrefs): Promise<PushPrefs> {
  const err = workoutPrefsError(next.workout);
  if (err) throw new Error(err);
  if (!next.enabled && !next.workout.enabled) {
    const sub = await currentSubscription();
    if (sub) {
      await call(cfg, 'unsubscribePush', { user_id: cfg.userId, endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
  } else {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Сповіщення не дозволено. Увімкни їх у Параметри → Сповіщення → Fitness.');
    const { publicKey } = await call<{ publicKey: string }>(cfg, 'pushKey');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    const w = next.workout;
    await call(cfg, 'subscribePush', {
      user_id: cfg.userId,
      subscription: sub.toJSON(),
      remind_time: next.time,
      weigh: next.enabled,
      workout: w.enabled ? { time: w.time, days: w.days, gap: w.gap } : null,
      app_url: location.origin + location.pathname
    });
  }
  savePushPrefs(cfg.userId!, next);
  return next;
}

export async function testPush(cfg: Config, kind: 'weigh' | 'workout' = 'weigh'): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) throw new Error('Пристрій не підписаний — увімкни нагадування ще раз');
  await call(cfg, 'testPush', { user_id: cfg.userId, endpoint: sub.endpoint, kind });
}
