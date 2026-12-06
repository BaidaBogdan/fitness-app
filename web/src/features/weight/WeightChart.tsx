import { useMemo, useState } from 'react';
import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts';
import { addDays, formatShort, type ISODate } from '../../lib/dates';
import { rolling7, type WeightEntry } from '../../lib/weightMetrics';

const RANGES = [
  { id: '30', label: '30 д', days: 30 },
  { id: '90', label: '90 д', days: 90 },
  { id: 'all', label: 'Все', days: Infinity }
] as const;

export function WeightChart({ entries, today }: { entries: WeightEntry[]; today: ISODate }) {
  const [range, setRange] = useState<(typeof RANGES)[number]['id']>('30');
  const data = useMemo(() => {
    const days = RANGES.find((r) => r.id === range)!.days;
    const from = Number.isFinite(days) ? addDays(today, -(days - 1)) : '0000-00-00';
    // ковзну рахуємо по всіх даних, щоб початок вікна не «просідав»
    return rolling7(entries).filter((p) => p.date >= from && p.date <= today);
  }, [entries, range, today]);

  if (data.length < 2) return <p className="muted center pad">Графік зʼявиться після кількох зважувань</p>;

  const values = data.flatMap((d) => [d.weight, d.rolling]);
  const lo = Math.floor(Math.min(...values) - 0.5);
  const hi = Math.ceil(Math.max(...values) + 0.5);

  return (
    <div>
      <div className="segmented">
        {RANGES.map((r) => (
          <button key={r.id} className={range === r.id ? 'active' : ''} onClick={() => setRange(r.id)}>
            {r.label}
          </button>
        ))}
      </div>
      <div className="chart">
        <ResponsiveContainer width="100%" height={220}>
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="date" tickFormatter={formatShort} tick={{ fontSize: 11, fill: 'var(--muted)' }} minTickGap={24} tickLine={false} axisLine={false} />
            <YAxis domain={[lo, hi]} tick={{ fontSize: 11, fill: 'var(--muted)' }} tickLine={false} axisLine={false} allowDecimals={false} />
            <Tooltip
              contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13 }}
              labelFormatter={(d) => formatShort(String(d))}
              formatter={(v, name) => [`${Number(v).toFixed(1)} кг`, name === 'rolling' ? 'Середня 7 д' : 'Вага']}
            />
            <Scatter dataKey="weight" fill="var(--muted)" r={3} isAnimationActive={false} />
            <Line dataKey="rolling" stroke="var(--accent)" strokeWidth={2.5} dot={false} type="monotone" isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="legend">
        <span><i className="dot" /> щоденна</span>
        <span><i className="line" /> середня за 7 днів</span>
      </div>
    </div>
  );
}
