import { useEffect, useRef, useState } from 'react';
import { useApp, useBootstrap, useOutboxState, useWrites } from '../../api/hooks';
import { clearErrors, hardReload, loadErrors } from '../../components/CrashGuard';
import { toast } from '../../components/Toast';
import { formatShort, todayLocal } from '../../lib/dates';
import { targetFor, targetHistory } from '../../lib/food';
import { isClaudeUrl, loadClaudeUrl, saveClaudeUrl } from '../../lib/claudeLink';
import { applyPushPrefs, loadPushPrefs, type PushPrefs, pushSupport, testPush, workoutPrefsError } from '../../lib/push';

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

      <FoodTargetsCard />

      <ClaudeLinkCard />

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

      <ErrorLogCard />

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

/** Останні збої (пише CrashGuard) — щоб знати, що спричинило білий екран. */
function ErrorLogCard() {
  const [errors, setErrors] = useState(loadErrors);
  if (!errors.length) return null;
  return (
    <section className="card">
      <h2>Збої</h2>
      {errors.map((e, i) => (
        <details key={i} className="top8">
          <summary className="small">
            {new Date(e.at).toLocaleString('uk-UA')}: {e.message}
          </summary>
          <pre className="muted" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 11 }}>
            Версія {e.build}
            {'\n'}
            {e.stack}
          </pre>
        </details>
      ))}
      <div className="row-between top8">
        <button
          className="btn small-btn"
          onClick={() => {
            void navigator.clipboard?.writeText(JSON.stringify(errors, null, 2)).then(() => toast('Скопійовано'));
          }}
        >
          Скопіювати
        </button>
        <button className="btn small-btn" onClick={() => void hardReload()}>Скинути кеш</button>
        <button
          className="btn small-btn"
          onClick={() => {
            clearErrors();
            setErrors([]);
          }}
        >
          Очистити
        </button>
      </div>
    </section>
  );
}

const TARGET_FIELDS = [
  { key: 'kcal', label: 'Ккал' },
  { key: 'protein', label: 'Білки, г' },
  { key: 'fat', label: 'Жири, г' },
  { key: 'carbs', label: 'Вуглеводи, г' }
] as const;

function FoodTargetsCard() {
  const { data } = useBootstrap();
  const writes = useWrites();
  const today = todayLocal();
  const history = targetHistory(data?.foodTargets);
  const t = targetFor(history, today);
  const fromData = () => ({
    kcal: t?.kcal != null ? String(t.kcal) : '',
    protein: t?.protein != null ? String(t.protein) : '',
    fat: t?.fat != null ? String(t.fat) : '',
    carbs: t?.carbs != null ? String(t.carbs) : ''
  });
  const [draft, setDraft] = useState(fromData);
  const [from, setFrom] = useState(today);
  // поточна ціль вперше підтягнулась з таблиці (або змінилась там) — оновлюємо поля
  const key = t ? `${t.from_date}|${t.updated_at}|${t.kcal}` : '';
  const [seen, setSeen] = useState(key);
  if (key !== seen) {
    setSeen(key);
    if (t) setDraft(fromData());
  }

  const n = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
  const kcal = n(draft.kcal);
  const macros = [n(draft.protein), n(draft.fat), n(draft.carbs)];
  const valid = kcal != null && kcal >= 500 && kcal <= 10000 && macros.every((m) => m == null || (m >= 0 && m <= 1000)) && !!from;
  const fromMacros = macros.every((m) => m != null) ? Math.round(macros[0]! * 4 + macros[1]! * 9 + macros[2]! * 4) : null;
  const g = (v: number | null) => (v == null ? '—' : v);

  return (
    <section className="card">
      <h2>Цілі харчування</h2>
      <div className="targets-grid">
        {TARGET_FIELDS.map((f) => (
          <label key={f.key} className="field">
            {f.label}
            <input inputMode="decimal" value={draft[f.key]} placeholder="—" onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} />
          </label>
        ))}
      </div>
      {fromMacros != null && <p className="muted small top8">За макросами виходить ≈ {fromMacros.toLocaleString('uk')} ккал на день.</p>}
      <div className="row-between top8">
        <label htmlFor="targets-from">Діє з</label>
        <input id="targets-from" className="time-input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
      </div>
      <p className="muted small top8">Минулі дні лишаються зі своїми цілями: нова ціль діє з цієї дати до наступної зміни.</p>
      <button
        className="btn primary top8 wide-btn"
        disabled={!valid}
        onClick={() => {
          writes.upsertFoodTargets({ kcal: kcal!, protein: macros[0], fat: macros[1], carbs: macros[2] }, from);
          toast('Цілі збережено');
        }}
      >
        Зберегти
      </button>
      {history.length > 0 && (
        <ul className="list top8">
          {[...history].reverse().map((h) => (
            <li key={h.from_date || 'start'} className="list-row">
              <span>{h.from_date ? `з ${formatShort(h.from_date)}` : 'від початку'}</span>
              <span className="muted small">
                {h.kcal} ккал · Б {g(h.protein)} Ж {g(h.fat)} В {g(h.carbs)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ClaudeLinkCard() {
  const [url, setUrl] = useState(loadClaudeUrl);
  const [saved, setSaved] = useState(loadClaudeUrl);
  const trimmed = url.trim();
  const valid = trimmed === '' || isClaudeUrl(trimmed);
  return (
    <section className="card">
      <h2>Claude Project «Їжа»</h2>
      <label className="field">
        Посилання на проджект
        <input
          type="url"
          inputMode="url"
          placeholder="https://claude.ai/project/…"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </label>
      {!valid && <p className="error small top8">Потрібне посилання на claude.ai</p>}
      <p className="muted small top8">Скопіюй адресу відкритого проджекта на claude.ai. Кнопка «Claude ↗» на Головній і у вкладці «Їжа» вестиме туди.</p>
      <button
        className="btn primary top8 wide-btn"
        disabled={!valid || trimmed === saved}
        onClick={() => {
          saveClaudeUrl(trimmed);
          setSaved(trimmed);
          toast(trimmed ? 'Посилання збережено' : 'Посилання прибрано');
        }}
      >
        Зберегти
      </button>
    </section>
  );
}

const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const GAPS = [0, 2, 3, 4, 5, 7];

function Reminders() {
  const { cfg } = useApp();
  /** збережене (застосоване на сервері) */
  const [prefs, setPrefs] = useState(() => loadPushPrefs(cfg.userId!));
  /** те, що на екрані; зміни часу/днів у ввімкненого нагадування зберігаються з затримкою */
  const [draft, setDraft] = useState(prefs);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const support = pushSupport();
  const saving = useRef(Promise.resolve());

  async function apply(next: PushPrefs, onFail?: () => void, okMsg?: string) {
    setBusy(true);
    setError('');
    const run = saving.current.then(async () => {
      try {
        setPrefs(await applyPushPrefs(cfg, next));
        if (okMsg) toast(okMsg);
      } catch (e) {
        setError((e as Error).message);
        onFail?.();
      } finally {
        setBusy(false);
      }
    });
    saving.current = run;
    return run;
  }

  // автозбереження змін у ввімкнених нагадуваннях
  const workoutErr = workoutPrefsError(draft.workout);
  useEffect(() => {
    const changed = JSON.stringify(draft) !== JSON.stringify(prefs);
    const sameSwitches = draft.enabled === prefs.enabled && draft.workout.enabled === prefs.workout.enabled;
    if (!changed || !sameSwitches || workoutErr || (!draft.enabled && !draft.workout.enabled)) return;
    if (!draft.time || (draft.workout.enabled && !draft.workout.time)) return;
    const t = setTimeout(() => void apply(draft, undefined, 'Нагадування оновлено'), 800);
    return () => clearTimeout(t);
  }, [draft, prefs, workoutErr]);

  // перемикачі — одразу (iOS просить дозвіл лише з обробника тапу)
  const toggleWeigh = () => {
    const next = { ...draft, enabled: !draft.enabled };
    setDraft(next);
    void apply(next, () => setDraft(prefs), next.enabled ? `Нагадування о ${next.time} увімкнено` : 'Нагадування про вагу вимкнено');
  };
  const toggleWorkout = () => {
    const next = { ...draft, workout: { ...draft.workout, enabled: !draft.workout.enabled } };
    const err = workoutPrefsError(next.workout);
    if (err) return setError(err);
    setDraft(next);
    void apply(next, () => setDraft(prefs), next.workout.enabled ? 'Нагадування про тренування увімкнено' : 'Нагадування про тренування вимкнено');
  };
  const setWorkout = (patch: Partial<PushPrefs['workout']>) => {
    setError('');
    setDraft((d) => ({ ...d, workout: { ...d.workout, ...patch } }));
  };
  const toggleDay = (day: number) =>
    setWorkout({ days: draft.workout.days.includes(day) ? draft.workout.days.filter((x) => x !== day) : [...draft.workout.days, day].sort() });

  const workoutLive = prefs.workout.enabled && draft.workout.enabled;
  const w = draft.workout;

  if (!support.ok) {
    return (
      <section className="card">
        <h2>Нагадування</h2>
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
      </section>
    );
  }

  const sendTest = (kind: 'weigh' | 'workout') =>
    void (async () => {
      setError('');
      try {
        await testPush(cfg, kind);
        toast('Тестове нагадування надіслано');
      } catch (e) {
        setError((e as Error).message);
      }
    })();

  return (
    <>
      <section className="card">
        <h2>Нагадування про зважування</h2>
        <div className="row-between">
          <label htmlFor="remind-time">Щодня о</label>
          <input
            id="remind-time"
            className="time-input"
            type="time"
            value={draft.time}
            onChange={(e) => setDraft({ ...draft, time: e.target.value })}
          />
          <button
            role="switch"
            aria-checked={draft.enabled}
            aria-label="Нагадування про зважування"
            className={`switch ${draft.enabled ? 'on' : ''}`}
            disabled={busy}
            onClick={toggleWeigh}
          />
        </div>
        <p className="muted small top8">Прийде, лише якщо вагу за сьогодні ще не внесено.</p>
        {prefs.enabled && draft.enabled && (
          <button className="btn link pad0" onClick={() => sendTest('weigh')}>
            Надіслати тестове
          </button>
        )}
      </section>

      <section className="card">
        <h2>Нагадування про тренування</h2>
        <div className="row-between">
          <label htmlFor="workout-time">Час</label>
          <input
            id="workout-time"
            className="time-input"
            type="time"
            value={w.time}
            onChange={(e) => setWorkout({ time: e.target.value })}
          />
          <button
            role="switch"
            aria-checked={w.enabled}
            aria-label="Нагадування про тренування"
            className={`switch ${w.enabled ? 'on' : ''}`}
            disabled={busy}
            onClick={toggleWorkout}
          />
        </div>
        <p className="muted small top8">У дні:</p>
        <div className="day-chips" role="group" aria-label="Дні тижня">
          {DAYS.map((label, i) => (
            <button key={label} className={`chip-btn ${w.days.includes(i + 1) ? 'on' : ''}`} aria-pressed={w.days.includes(i + 1)} onClick={() => toggleDay(i + 1)}>
              {label}
            </button>
          ))}
        </div>
        <p className="muted small top8">Або після перерви:</p>
        <div className="day-chips" role="group" aria-label="Перерва між тренуваннями">
          {GAPS.map((g) => (
            <button key={g} className={`chip-btn ${w.gap === g ? 'on' : ''}`} aria-pressed={w.gap === g} onClick={() => setWorkout({ gap: g })}>
              {g ? `${g}+ дн.` : 'ні'}
            </button>
          ))}
        </div>
        <p className="muted small top8">Не прийде, якщо сьогодні вже було тренування.</p>
        {workoutErr && <p className="error top8">{workoutErr}</p>}
        {workoutLive && !workoutErr && (
          <button className="btn link pad0" onClick={() => sendTest('workout')}>
            Надіслати тестове
          </button>
        )}
      </section>
      {error && <p className="error center">{error}</p>}
    </>
  );
}
