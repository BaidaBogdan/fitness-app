import { useState } from 'react';
import { useApp, useBootstrap, useOutboxState } from '../../api/hooks';
import { toast } from '../../components/Toast';
import { disablePush, enablePush, loadPushPrefs, pushSupport, testPush } from '../../lib/push';

export function SettingsScreen({ onClose }: { onClose: () => void }) {
  const { cfg, switchUser, logout, outbox } = useApp();
  const { data } = useBootstrap();
  const { items, syncing, lastError } = useOutboxState();
  const host = (() => {
    try {
      return new URL(cfg.apiUrl).host;
    } catch {
      return cfg.apiUrl;
    }
  })();

  return (
    <div className="screen">
      <header className="detail-header">
        <button className="btn link back" onClick={onClose}>‹ Назад</button>
        <h1>Налаштування</h1>
      </header>

      <section className="card">
        <h2>Профіль</h2>
        <div className="row-between">
          <span className="profile">
            <span className="avatar sm">{(data?.user.name ?? '?').slice(0, 1).toUpperCase()}</span>
            <b>{data?.user.name ?? cfg.userId}</b>
          </span>
          <button className="btn small-btn" onClick={switchUser}>Змінити</button>
        </div>
      </section>

      <Reminders />

      <section className="card">
        <h2>Синхронізація</h2>
        <div className="row-between">
          <span className={lastError && items.length ? 'error' : ''}>
            {items.length ? `Не відправлено змін: ${items.length}` : 'Усе збережено в таблиці ✓'}
          </span>
          {items.length > 0 && (
            <button className="btn small-btn" disabled={syncing} onClick={() => void outbox.flush()}>
              {syncing ? '…' : 'Відправити'}
            </button>
          )}
        </div>
        {lastError && <p className="muted small top8">Остання помилка: {lastError}</p>}
        <p className="muted small top8">Сервер: {host}</p>
      </section>

      <button
        className="btn link danger"
        onClick={() => {
          const warn = items.length ? `\n\nУвага: ${items.length} не відправлених змін буде втрачено.` : '';
          if (confirm('Відключити апку від таблиці? Потрібно буде знову ввести URL і токен.' + warn)) logout();
        }}
      >
        Відключитись від таблиці
      </button>
      <p className="muted small center">Версія {__BUILD__}</p>
    </div>
  );
}

function Reminders() {
  const { cfg } = useApp();
  const [prefs, setPrefs] = useState(() => loadPushPrefs(cfg.userId!));
  const [time, setTime] = useState(prefs.time);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const support = pushSupport();

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const toggle = () =>
    run(async () => {
      if (prefs.enabled) {
        setPrefs(await disablePush(cfg));
        toast('Нагадування вимкнено');
      } else {
        setPrefs(await enablePush(cfg, time));
        toast(`Нагадування о ${time} увімкнено`);
      }
    });

  const changeTime = (t: string) => {
    setTime(t);
    if (prefs.enabled && t)
      void run(async () => {
        setPrefs(await enablePush(cfg, t));
        toast(`Нагадування о ${t}`);
      });
  };

  return (
    <section className="card">
      <h2>Нагадування про зважування</h2>
      {!support.ok ? (
        <p className="small">
          {support.reason === 'install' && (
            <>
              На iPhone нагадування працюють лише з початкового екрана: у Safari <b>Поділитися → На початковий екран</b>, відкрий апку
              звідти й повернись сюди.
            </>
          )}
          {support.reason === 'unsupported' && 'Цей браузер не підтримує пуш-сповіщення.'}
          {support.reason === 'denied' && 'Сповіщення заборонено. Дозволь їх у Параметри → Сповіщення → Fitness.'}
        </p>
      ) : (
        <>
          <div className="row-between">
            <label htmlFor="remind-time">Щодня о</label>
            <input
              id="remind-time"
              className="time-input"
              type="time"
              value={time}
              disabled={busy}
              onChange={(e) => changeTime(e.target.value)}
            />
            <button
              role="switch"
              aria-checked={prefs.enabled}
              aria-label="Нагадування"
              className={`switch ${prefs.enabled ? 'on' : ''}`}
              disabled={busy}
              onClick={() => void toggle()}
            />
          </div>
          <p className="muted small top8">Прийде, лише якщо вагу за сьогодні ще не внесено.</p>
          {prefs.enabled && (
            <button className="btn link pad0" disabled={busy} onClick={() => void run(async () => (await testPush(cfg), toast('Тестове нагадування надіслано')))}>
              Надіслати тестове
            </button>
          )}
        </>
      )}
      {error && <p className="error top8">{error}</p>}
    </section>
  );
}
