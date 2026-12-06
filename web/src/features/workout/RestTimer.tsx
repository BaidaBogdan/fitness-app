import { useEffect, useState } from 'react';

const PRESETS = [60, 90, 120, 180];
const PREF_KEY = 'fitness.rest';

export function loadRestPref(): number {
  const n = Number(localStorage.getItem(PREF_KEY));
  return PRESETS.includes(n) ? n : 90;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Плашка відпочинку над таб-баром. endAt — коли закінчиться (ms), null — прихована. */
export function RestTimer({ endAt, setEndAt }: { endAt: number | null; setEndAt: (v: number | null) => void }) {
  const [now, setNow] = useState(Date.now());
  const [duration, setDuration] = useState(loadRestPref);

  useEffect(() => {
    if (!endAt) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [endAt]);

  const left = endAt ? Math.max(0, Math.ceil((endAt - now) / 1000)) : 0;
  const over = !!endAt && left === 0;

  useEffect(() => {
    if (over) navigator.vibrate?.([200, 100, 200]);
  }, [over]);

  if (!endAt) return null;

  function pick(s: number) {
    setDuration(s);
    localStorage.setItem(PREF_KEY, String(s));
    setEndAt(Date.now() + s * 1000);
  }

  const pct = Math.min(100, (left / duration) * 100);

  return (
    <div className={`rest ${over ? 'over' : ''}`} role="timer">
      <div className="rest-bar" style={{ width: `${pct}%` }} />
      <div className="rest-row">
        <span className="rest-time">{over ? 'Час! 💪' : `Відпочинок ${mmss(left)}`}</span>
        <div className="rest-actions">
          {!over && (
            <button onClick={() => setEndAt(endAt + 30_000)} aria-label="Додати 30 секунд">
              +30
            </button>
          )}
          <select value={duration} onChange={(e) => pick(Number(e.target.value))} aria-label="Тривалість відпочинку">
            {PRESETS.map((s) => (
              <option key={s} value={s}>
                {mmss(s)}
              </option>
            ))}
          </select>
          <button onClick={() => setEndAt(null)} aria-label="Сховати таймер">
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}
