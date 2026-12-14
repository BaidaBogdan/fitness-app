import { useMemo, useState } from 'react';
import { Bar as RBar, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useBootstrap } from '../../api/hooks';
import { Skeleton } from '../../components/ui';
import { addDays, formatShort, formatWithWeekday, todayLocal } from '../../lib/dates';
import { avgLogged, dayTotals, fmtG, fmtKcal, groupByMeal, targetFor, targetHistory, weekSeries } from '../../lib/food';
import { KcalSummary, MacroBars } from './FoodParts';
import { ClaudeButton } from './ClaudeButton';

export function FoodScreen({ initialDate }: { initialDate?: string | null }) {
  const { data } = useBootstrap();
  const today = todayLocal();
  const [date, setDate] = useState(() => (initialDate && initialDate <= today ? initialDate : today));
  const food = useMemo(() => data?.food ?? [], [data]);
  const history = useMemo(() => targetHistory(data?.foodTargets), [data]);
  const targets = targetFor(history, date);

  const totals = useMemo(() => dayTotals(food, date), [food, date]);
  const meals = useMemo(() => groupByMeal(food, date), [food, date]);
  const week = useMemo(() => weekSeries(food, date, history), [food, date, history]);
  const maxTarget = Math.max(0, ...week.map((d) => d.target ?? 0));
  const avg = useMemo(() => avgLogged(week), [week]);

  if (!data) return <Skeleton />;

  return (
    <div className="screen">
      <header className="screen-header">
        <h1>Їжа</h1>
        <ClaudeButton />
      </header>

      <section className="card">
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
        <KcalSummary totals={totals} targets={targets} />
        <MacroBars totals={totals} targets={targets} />
        {!targets && <p className="muted small top8">Задай цілі в Налаштуваннях, щоб бачити, скільки лишилось.</p>}
      </section>

      {meals.length === 0 ? (
        <div className="center pad">
          <p className="muted">{date === today ? 'Ще нічого не записано.' : 'За цей день записів немає.'}</p>
          <ClaudeButton big label="Записати в Claude" />
        </div>
      ) : (
        meals.map((m) => (
          <section className="card" key={m.meal_id}>
            <div className="row-between">
              <h2>{m.meal}</h2>
              <span className="muted small nowrap">{fmtKcal(m.totals.kcal)} ккал</span>
            </div>
            <ul className="food-list">
              {m.items.map((it) => (
                <li key={it.entry_id || it.item}>
                  <span className="food-item">
                    <span>{it.item}</span>
                    {(it.grams != null || it.note) && (
                      <span className="muted small">{[it.grams != null && `${fmtG(it.grams)} г`, it.note].filter(Boolean).join(' · ')}</span>
                    )}
                  </span>
                  <span className="food-nums">
                    <b>{fmtG(it.kcal)}</b>
                    <span className="muted small">
                      {fmtG(it.protein)}/{fmtG(it.fat)}/{fmtG(it.carbs)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      <section className="card">
        <h2>Тиждень</h2>
        <div className="chart">
          <ResponsiveContainer width="100%" height={180}>
            <ComposedChart data={week} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
              <XAxis dataKey="date" tickFormatter={(d) => formatWithWeekday(String(d)).slice(0, 2)} tick={{ fontSize: 11, fill: 'var(--muted)' }} tickLine={false} axisLine={false} />
              <YAxis
                domain={[0, (max: number) => Math.ceil((Math.max(max, maxTarget) * 1.08) / 100) * 100]}
                tick={{ fontSize: 11, fill: 'var(--muted)' }}
                tickLine={false}
                axisLine={false}
                allowDecimals={false}
              />
              <Tooltip
                cursor={{ fill: 'var(--grid)' }}
                contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13 }}
                labelFormatter={(d) => formatWithWeekday(String(d))}
                formatter={(v, name) => [`${fmtKcal(Number(v))} ккал`, name === 'target' ? 'Ціль' : 'Спожито']}
              />
              <RBar dataKey="kcal" radius={[6, 6, 0, 0]} isAnimationActive={false} onClick={(d) => d?.payload?.date && setDate(d.payload.date)}>
                {week.map((d) => (
                  <Cell key={d.date} fill={d.date === date ? 'var(--accent)' : 'var(--grid-strong, var(--border))'} />
                ))}
              </RBar>
              <Line dataKey="target" type="step" stroke="var(--muted)" strokeDasharray="4 4" strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        {avg ? (
          <p className="muted small">
            Середнє за {avg.days} {avg.days === 1 ? 'день' : 'дн.'} з записами ({formatShort(week[0].date)} – {formatShort(week[6].date)}):{' '}
            <b>{fmtKcal(avg.kcal)} ккал</b>
            {avg.target != null && ` з ${fmtKcal(avg.target)}`} · Б {fmtG(avg.protein)} · Ж {fmtG(avg.fat)} · В {fmtG(avg.carbs)}
          </p>
        ) : (
          <p className="muted small">За ці 7 днів записів немає.</p>
        )}
      </section>
      <p className="muted small center">Щоб додати чи виправити їжу, напиши в Claude Project «Їжа» (кнопка вгорі).</p>
    </div>
  );
}
