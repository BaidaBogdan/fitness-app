import { Component, type ReactNode } from 'react';

/**
 * Захист від «білого екрана»: без error boundary будь-яка помилка рендеру демонтує весь React,
 * і на iPhone лишається пустий фон без жодного шансу щось натиснути.
 * Тут: журнал останніх помилок (localStorage) + екран з текстом помилки і кнопками відновлення.
 */

const LOG_KEY = 'fitness.errors';

export interface ErrorEntry {
  at: string;
  build: string;
  message: string;
  stack?: string;
}

export function loadErrors(): ErrorEntry[] {
  try {
    const v = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function clearErrors() {
  localStorage.removeItem(LOG_KEY);
}

export function logError(err: unknown, extra?: string) {
  try {
    const e = err instanceof Error ? err : new Error(String(err));
    const entry: ErrorEntry = {
      at: new Date().toISOString(),
      build: __BUILD__,
      message: e.message || String(err),
      stack: [e.stack, extra].filter(Boolean).join('\n').slice(0, 2000)
    };
    localStorage.setItem(LOG_KEY, JSON.stringify([entry, ...loadErrors()].slice(0, 5)));
  } catch {
    /* localStorage недоступний — нічого не робимо */
  }
}

export function installGlobalErrorLog() {
  window.addEventListener('error', (e) => logError(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => logError(e.reason));
}

/** Свіжий старт: прибрати service worker, кеші файлів і кеш даних. Черга змін і чернетка лишаються. */
export async function hardReload() {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
    await Promise.all(regs.map((r) => r.unregister()));
    if ('caches' in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
    Object.keys(localStorage)
      .filter((k) => k.startsWith('fitness.snapshot.'))
      .forEach((k) => localStorage.removeItem(k));
  } finally {
    location.reload();
  }
}

export class CrashGuard extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    logError(error, info.componentStack ?? undefined);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="screen" style={{ padding: '24px 16px', paddingTop: 'max(24px, env(safe-area-inset-top))' }}>
        <section className="card">
          <h2>Щось зламалось</h2>
          <p className="muted small">Дані в безпеці: незбережені зміни і чернетка тренування лишаються на телефоні.</p>
          <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 12, maxHeight: 220, overflow: 'auto' }}>
            {error.message}
            {'\n'}
            {(error.stack ?? '').split('\n').slice(0, 6).join('\n')}
          </pre>
          <p className="muted small">Версія {__BUILD__}</p>
          <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
            <button className="btn primary" onClick={() => location.reload()}>Перезавантажити</button>
            <button className="btn" onClick={() => void hardReload()}>Скинути кеш і перезавантажити</button>
          </div>
        </section>
      </div>
    );
  }
}
