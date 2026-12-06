import type { ReactNode } from 'react';

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

export function kg(n: number | null | undefined, digits = 1) {
  return n == null ? '—' : `${n.toFixed(digits)} кг`;
}

/** Зміна ваги зі стрілкою; без оцінки «добре/погано» — мета (схуднення/набір) у кожного своя. */
export function signedKg(n: number | null | undefined, digits = 1) {
  if (n == null) return '—';
  const r = Number(n.toFixed(digits));
  if (r === 0) return '±0 кг';
  return `${r > 0 ? '▲ +' : '▼ '}${r.toFixed(digits)} кг`;
}

export function signedPct(n: number | null | undefined) {
  if (n == null) return '';
  return `${n > 0 ? '+' : ''}${n.toFixed(1)}%`;
}
