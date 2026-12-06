import { useEffect, useMemo, useRef, useState } from 'react';
import { useBootstrap, useDeleteWeight, useUpsertWeight } from '../../api/hooks';
import { kg, signedKg, signedPct, Stat } from '../../components/ui';
import { addDays, formatShort, formatWithWeekday, todayLocal } from '../../lib/dates';
import { round2, sortByDate, summarize, weeklyStats, type WeightEntry } from '../../lib/weightMetrics';
import { WeightChart } from './WeightChart';

export function WeightScreen() {
  const { data } = useBootstrap();
  const today = todayLocal();
  const entries: WeightEntry[] = useMemo(
    () => (data?.bodyWeight ?? []).map((r) => ({ date: r.date, weight_kg: r.weight_kg })),
    [data]
  );
  const summary = useMemo(() => summarize(entries, today), [entries, today]);
  const weeks = useMemo(() => weeklyStats(entries.filter((e) => e.date <= today)).reverse().slice(0, 8), [entries, today]);
  const history = useMemo(() => sortByDate(entries).reverse().slice(0, 60), [entries]);

  const [date, setDate] = useState(today);
  const formRef = useRef<HTMLDivElement>(null);

  return (
    <div className="screen">
      <header className="screen-header">
        <h1>Вага</h1>
      </header>

      <div ref={formRef}>
        <WeightEntryCard entries={entries} date={date} setDate={setDate} today={today} />
      </div>

      <section className="grid2">
        <Stat label="Середня цього тижня" value={kg(summary.thisWeek?.avg, 2)} sub={summary.thisWeek ? `${summary.thisWeek.count} зважувань` : 'немає даних'} />
        <Stat
          label="До минулого тижня"
          value={signedKg(summary.weekDelta, 2)}
          sub={summary.lastWeek ? `${signedPct(summary.weekDeltaPct)} · було ${kg(summary.lastWeek.avg, 2)}` : 'немає даних'}
        />
        <Stat label="Середня 7 днів" value={kg(summary.rolling7, 2)} sub="ковзна" />
        <Stat label="Від старту" value={signedKg(summary.sinceStart)} sub={summary.start ? `${kg(summary.start.weight_kg)} · ${formatShort(summary.start.date)}` : ''} />
        <Stat label="Мінімум" value={kg(summary.min?.weight_kg)} sub={summary.min ? formatShort(summary.min.date) : ''} />
        <Stat label="Максимум" value={kg(summary.max?.weight_kg)} sub={summary.max ? formatShort(summary.max.date) : ''} />
      </section>
      {summary.latest && (
        <p className="muted small center">
          За 30 днів: {summary.daysTrackedLast30} зважувань, пропущено {summary.missedLast30}
        </p>
      )}

      <section className="card">
        <h2>Динаміка</h2>
        <WeightChart entries={entries} today={today} />
      </section>

      {weeks.length > 0 && (
        <section className="card">
          <h2>По тижнях</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Тиждень</th>
                <th>Середня</th>
                <th>Зміна</th>
                <th>Днів</th>
              </tr>
            </thead>
            <tbody>
              {weeks.map((w, i) => {
                const prev = weeks[i + 1];
                return (
                  <tr key={w.weekStart}>
                    <td>
                      {formatShort(w.weekStart)} – {formatShort(addDays(w.weekStart, 6))}
                    </td>
                    <td className="num">{w.avg.toFixed(2)}</td>
                    <td className="num">{prev ? signedKg(round2(w.avg - prev.avg), 2).replace(' кг', '') : '—'}</td>
                    <td className="num">{w.count}/7</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {history.length > 0 && (
        <section className="card">
          <h2>Історія</h2>
          <ul className="list">
            {history.map((e) => (
              <li key={e.date}>
                <button
                  className="list-row"
                  onClick={() => {
                    setDate(e.date);
                    formRef.current?.scrollIntoView({ behavior: 'smooth' });
                  }}
                >
                  <span>{formatWithWeekday(e.date)}</span>
                  <span className="num">{e.weight_kg.toFixed(1)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function WeightEntryCard({
  entries,
  date,
  setDate,
  today
}: {
  entries: WeightEntry[];
  date: string;
  setDate: (d: string) => void;
  today: string;
}) {
  const upsert = useUpsertWeight();
  const del = useDeleteWeight();
  const existing = entries.find((e) => e.date === date);
  // дефолт: значення за цю дату, інакше останнє відоме до неї
  const fallback = useMemo(() => sortByDate(entries.filter((e) => e.date < date)).pop()?.weight_kg, [entries, date]);
  const [value, setValue] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const v = existing?.weight_kg ?? fallback;
    setValue(v != null ? v.toFixed(1) : '');
    setSaved(false);
  }, [date, existing?.weight_kg, fallback]);

  const num = Number(value.replace(',', '.'));
  const valid = value !== '' && num > 20 && num < 400;
  const bump = (d: number) => {
    setValue((Math.round(((valid ? num : fallback ?? 70) + d) * 10) / 10).toFixed(1));
    setSaved(false);
  };

  function save() {
    if (!valid) return;
    upsert.mutate(
      { date, kg: Math.round(num * 100) / 100 },
      { onSuccess: () => setSaved(true) }
    );
  }

  return (
    <section className="card entry">
      <div className="entry-date">
        <button className="icon-btn" aria-label="Попередній день" onClick={() => setDate(addDays(date, -1))}>
          ‹
        </button>
        <label className="date-label">
          {date === today ? 'Сьогодні' : formatWithWeekday(date)}
          <input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <button className="icon-btn" aria-label="Наступний день" disabled={date >= today} onClick={() => setDate(addDays(date, 1))}>
          ›
        </button>
      </div>

      <div className="entry-input">
        <button className="step" onClick={() => bump(-0.1)} aria-label="мінус 0.1">
          −
        </button>
        <input
          aria-label="Вага, кг"
          inputMode="decimal"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setSaved(false);
          }}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          placeholder="0.0"
        />
        <span className="unit">кг</span>
        <button className="step" onClick={() => bump(0.1)} aria-label="плюс 0.1">
          +
        </button>
      </div>

      <button className="btn primary" disabled={!valid || upsert.isPending} onClick={save}>
        {upsert.isPending ? 'Зберігаю…' : saved ? '✓ Збережено' : existing ? 'Оновити' : 'Зберегти'}
      </button>
      {upsert.isError && <p className="error">{(upsert.error as Error).message}</p>}
      {existing && (
        <button
          className="btn link danger"
          disabled={del.isPending}
          onClick={() => confirm(`Видалити вагу за ${formatShort(date)}?`) && del.mutate(date)}
        >
          Видалити запис
        </button>
      )}
    </section>
  );
}
