import { useMemo, useState } from 'react';
import type { Exercise } from '../../api/types';
import { pickerGroups } from '../../lib/program';
import { Sheet } from './Sheet';

/** Вибір вправи: пошук, підказані (напр., пропущені з шаблону), решта активних, «+ Нова вправа». */
export function ExercisePicker({
  exercises,
  exclude,
  suggested,
  suggestedLabel = 'З шаблону',
  onPick,
  onCreate,
  onClose
}: {
  exercises: Exercise[];
  exclude: Set<string>;
  suggested?: string[];
  suggestedLabel?: string;
  onPick: (exerciseId: string) => void;
  onCreate: (name: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const g = pickerGroups(exercises, exclude, suggested);
    const s = q.trim().toLowerCase();
    if (!s) return g;
    const match = (e: Exercise) => e.name.toLowerCase().includes(s) || e.muscles.toLowerCase().includes(s);
    return { suggested: g.suggested.filter(match), rest: g.rest.filter(match) };
  }, [exercises, exclude, suggested, q]);

  const row = (e: Exercise) => (
    <li key={e.exercise_id}>
      <button className="list-row pick-row" onClick={() => onPick(e.exercise_id)}>
        <span>
          {e.name}
          {e.muscles && <span className="muted small block">{e.muscles}</span>}
        </span>
        <span className="plus">+</span>
      </button>
    </li>
  );

  return (
    <Sheet title="Додати вправу" onClose={onClose}>
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Пошук" aria-label="Пошук вправи" />
      {groups.suggested.length > 0 && (
        <>
          <h3 className="group-title">{suggestedLabel}</h3>
          <ul className="list">{groups.suggested.map(row)}</ul>
        </>
      )}
      {groups.rest.length > 0 && (
        <>
          {groups.suggested.length > 0 && <h3 className="group-title">Інші вправи</h3>}
          <ul className="list">{groups.rest.map(row)}</ul>
        </>
      )}
      {!groups.suggested.length && !groups.rest.length && <p className="muted center pad">{q ? 'Нічого не знайдено' : 'Усі вправи вже додано'}</p>}
      <button className="btn create-btn" onClick={() => onCreate(q.trim())}>
        + Нова вправа{q.trim() ? ` «${q.trim()}»` : ''}
      </button>
    </Sheet>
  );
}
