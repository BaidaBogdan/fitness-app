import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Bootstrap } from '../../api/types';
import { Stat } from '../../components/ui';
import { formatShort, formatWithWeekday } from '../../lib/dates';
import { exerciseHistory, exerciseKind, formatMetric, METRIC_LABEL, type MetricId, metricsFor, prMetricsFor } from '../../lib/progress';
import { formatSets } from '../../lib/workout';

const METRIC_HINT: Record<MetricId, string> = {
  top: 'найбільша вага в підході',
  e1rm: 'оцінка разового максимуму (формула Епле)',
  volume: 'вага × повтори, сума за тренування',
  total: 'сума по всіх підходах',
  best: 'найкращий підхід'
};

export function ExerciseDetail({ data, exerciseId, onBack }: { data: Bootstrap; exerciseId: string; onBack: () => void }) {
  const ex = data.exercises.find((e) => e.exercise_id === exerciseId);
  const history = useMemo(() => exerciseHistory(data, exerciseId), [data, exerciseId]);
  const kind = ex ? exerciseKind(ex, history) : 'weighted';
  const metrics = metricsFor(kind);
  const [metric, setMetric] = useState<MetricId>(metrics[0]);
  const m = metrics.includes(metric) ? metric : metrics[0];

  if (!ex) {
    return (
      <div className="screen">
        <button className="btn link" onClick={onBack}>‹ Прогрес</button>
        <p className="muted center pad">Вправу не знайдено</p>
      </div>
    );
  }

  const first = history[0];
  const last = history[history.length - 1];
  const best = history.length ? Math.max(...history.map((p) => p[m])) : 0;
  const prCount = history.filter((p) => p.prs.includes(m)).length;
  const fmt = (v: number) => formatMetric(m, v, kind);
  const values = history.map((p) => p[m]);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.max(hi * 0.1, 1);
  const prKeys = prMetricsFor(kind);

  return (
    <div className="screen">
      <header className="detail-header">
        <button className="btn link back" onClick={onBack}>‹ Прогрес</button>
        <h1>{ex.name}</h1>
        <p className="muted small">
          {[ex.muscles, ex.per_side ? 'на кожну сторону' : ''].filter(Boolean).join(' · ')}
          {ex.video_url && (
            <>
              {' · '}
              <a href={ex.video_url} target="_blank" rel="noreferrer">відео</a>
            </>
          )}
        </p>
      </header>

      {history.length === 0 ? (
        <p className="muted center pad">Ще немає виконаних підходів.</p>
      ) : (
        <>
          <section className="card">
            <div className="segmented">
              {metrics.map((x) => (
                <button key={x} className={m === x ? 'active' : ''} onClick={() => setMetric(x)}>
                  {METRIC_LABEL[x]}
                </button>
              ))}
            </div>
            <p className="muted small hint">{METRIC_HINT[m]}</p>
            {history.length < 2 ? (
              <p className="muted center pad">Графік зʼявиться після другого тренування</p>
            ) : (
              <div className="chart">
                <ResponsiveContainer width="100%" height={220}>
                  <LineChart data={history} margin={{ top: 12, right: 12, bottom: 0, left: -8 }}>
                    <CartesianGrid stroke="var(--grid)" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={formatShort} tick={{ fontSize: 11, fill: 'var(--muted)' }} minTickGap={20} tickLine={false} axisLine={false} />
                    <YAxis
                      domain={lo === hi ? [Math.max(0, Math.floor(lo - pad)), Math.ceil(hi + pad)] : ['auto', 'auto']}
                      tick={{ fontSize: 11, fill: 'var(--muted)' }}
                      tickLine={false}
                      axisLine={false}
                      width={48}
                      allowDecimals={false}
                    />
                    <Tooltip
                      contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13 }}
                      labelFormatter={(d) => formatShort(String(d))}
                      formatter={(v) => [fmt(Number(v)), METRIC_LABEL[m]]}
                    />
                    <Line
                      dataKey={m}
                      stroke="var(--accent)"
                      strokeWidth={2.5}
                      isAnimationActive={false}
                      dot={(props: { cx?: number; cy?: number; index?: number }) => {
                        const isPr = history[props.index ?? 0]?.prs.includes(m);
                        return (
                          <circle
                            key={props.index}
                            cx={props.cx}
                            cy={props.cy}
                            r={isPr ? 5.5 : 3.5}
                            fill={isPr ? 'var(--pr)' : 'var(--card)'}
                            stroke={isPr ? 'var(--pr)' : 'var(--accent)'}
                            strokeWidth={2}
                          />
                        );
                      }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
            {prKeys.includes(m) && prCount > 0 && history.length > 1 && (
              <div className="legend">
                <span><i className="dot pr" /> рекорд</span>
              </div>
            )}
          </section>

          <section className="grid2">
            <Stat label="Остання" value={fmt(last[m])} sub={formatShort(last.date)} />
            <Stat label="Найкраща" value={fmt(best)} sub={`рекордів: ${prCount}`} />
            <Stat
              label="Від першого"
              value={last[m] === first[m] ? '±0' : `${last[m] > first[m] ? '▲ +' : '▼ −'}${fmt(Math.round(Math.abs(last[m] - first[m]) * 10) / 10)}`}
              sub={`з ${formatShort(first.date)}`}
            />
            <Stat label="Тренувань" value={history.length} />
          </section>

          <section className="card">
            <h2>Історія</h2>
            <ul className="list">
              {[...history].reverse().map((p) => (
                <li key={p.session_id} className="hist-row">
                  <div>
                    <b>{formatWithWeekday(p.date)}</b>
                    {p.prs.length > 0 && <span className="pr-chip">🏆 {p.prs.map((x) => METRIC_LABEL[x]).join(', ')}</span>}
                  </div>
                  <div className="muted small">
                    {formatSets(p.sets, ex.unit)}
                    {p.weight_note && ` · ${p.weight_note}`}
                    {kind === 'weighted' && ` · ${p.volume.toLocaleString('uk')} кг тоннаж`}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
