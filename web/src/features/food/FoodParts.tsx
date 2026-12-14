import type { FoodTargets } from '../../api/types';
import { fmtG, fmtKcal, MACROS, type Macros, pct } from '../../lib/food';

/** Смужка прогресу; понад ціль — помаранчева. */
export function Bar({ value, target, thin }: { value: number; target: number | null | undefined; thin?: boolean }) {
  const p = pct(value, target);
  if (p == null) return null;
  return (
    <div className={`food-bar ${thin ? 'thin' : ''} ${p > 1.05 ? 'over' : ''}`}>
      <i style={{ width: `${Math.min(p, 1) * 100}%` }} />
    </div>
  );
}

/** «1 240 / 2 300 ккал» + смужка + рядок «лишилось». */
export function KcalSummary({ totals, targets }: { totals: Macros; targets: FoodTargets | null | undefined }) {
  const left = targets ? Math.round(targets.kcal - totals.kcal) : null;
  return (
    <div>
      <div className="row-between food-kcal">
        <p className="big">
          {fmtKcal(totals.kcal)}
          {targets && <span className="muted"> / {fmtKcal(targets.kcal)}</span>}
          <span className="unit"> ккал</span>
        </p>
        {left != null && <span className="muted small nowrap">{left >= 0 ? `лишилось ${fmtKcal(left)}` : `понад ${fmtKcal(-left)}`}</span>}
      </div>
      <Bar value={totals.kcal} target={targets?.kcal} />
    </div>
  );
}

/** Компактний рядок «Б 86/160  Ж 52/80  В 98/230». */
export function MacroLine({ totals, targets }: { totals: Macros; targets: FoodTargets | null | undefined }) {
  return (
    <p className="food-macros small">
      {MACROS.map((m) => (
        <span key={m.key}>
          {m.short} <b>{fmtG(totals[m.key])}</b>
          {targets?.[m.key] != null && <span className="muted">/{fmtG(targets[m.key])}</span>}
        </span>
      ))}
    </p>
  );
}

/** Три рядки з назвою, грамами і смужкою кожного макросу. */
export function MacroBars({ totals, targets }: { totals: Macros; targets: FoodTargets | null | undefined }) {
  return (
    <div className="macro-bars">
      {MACROS.map((m) => (
        <div key={m.key} className="macro-row">
          <span>{m.label}</span>
          <span className="num">
            {fmtG(totals[m.key])}
            {targets?.[m.key] != null && <span className="muted"> / {fmtG(targets[m.key])}</span>} г
          </span>
          <Bar value={totals[m.key]} target={targets?.[m.key]} thin />
        </div>
      ))}
    </div>
  );
}
