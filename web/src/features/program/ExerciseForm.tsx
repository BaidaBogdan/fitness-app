import { useState } from 'react';
import type { Exercise } from '../../api/types';
import { type ExerciseInput, newExerciseId } from '../../lib/program';
import { Sheet } from './Sheet';

/** Створення / редагування вправи. `inTemplates` — де вона є (для попередження при вимкненні). */
export function ExerciseForm({
  initial,
  defaultName = '',
  inTemplates = [],
  onSave,
  onClose
}: {
  initial?: Exercise;
  defaultName?: string;
  inTemplates?: string[];
  onSave: (ex: ExerciseInput) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? defaultName);
  const [muscles, setMuscles] = useState(initial?.muscles ?? '');
  const [unit, setUnit] = useState<'reps' | 'sec'>(initial?.unit ?? 'reps');
  const [perSide, setPerSide] = useState(initial?.per_side ?? false);
  const [video, setVideo] = useState(initial?.video_url ?? '');
  const [active, setActive] = useState(initial?.active ?? true);
  const [error, setError] = useState('');

  function save() {
    const n = name.trim();
    if (!n) return setError('Вкажи назву');
    const v = video.trim();
    if (v && !/^https?:\/\//i.test(v)) return setError('Посилання має починатися з http:// або https://');
    if (initial?.active && !active && inTemplates.length && !confirm(`Вправу буде прибрано з шаблонів ${inTemplates.join(', ')}. Історія лишиться. Вимкнути?`)) return;
    onSave({
      exercise_id: initial?.exercise_id ?? newExerciseId(),
      name: n,
      muscles: muscles.trim(),
      unit,
      per_side: perSide,
      video_url: v,
      active
    });
  }

  return (
    <Sheet title={initial ? 'Вправа' : 'Нова вправа'} onClose={onClose}>
      <div className="form">
        <label className="field">
          Назва
          <input value={name} autoFocus={!initial} onChange={(e) => (setName(e.target.value), setError(''))} placeholder="Напр., Жим гантелей лежачи" />
        </label>
        <label className="field">
          Мʼязи
          <input value={muscles} onChange={(e) => setMuscles(e.target.value)} placeholder="Груди, трицепс" />
        </label>
        <div className="field">
          Що рахуємо
          <div className="segmented wide">
            <button className={unit === 'reps' ? 'active' : ''} onClick={() => setUnit('reps')}>Повтори</button>
            <button className={unit === 'sec' ? 'active' : ''} onClick={() => setUnit('sec')}>Секунди</button>
          </div>
        </div>
        <div className="row-between">
          <span>На кожну сторону</span>
          <button role="switch" aria-checked={perSide} aria-label="На кожну сторону" className={`switch ${perSide ? 'on' : ''}`} onClick={() => setPerSide(!perSide)} />
        </div>
        <label className="field">
          Відео техніки
          <input value={video} inputMode="url" onChange={(e) => (setVideo(e.target.value), setError(''))} placeholder="https://…" />
        </label>
        {initial && (
          <div>
            <div className="row-between">
              <span>Активна</span>
              <button role="switch" aria-checked={active} aria-label="Активна" className={`switch ${active ? 'on' : ''}`} onClick={() => setActive(!active)} />
            </div>
            <p className="muted small top8">Вимкнена вправа зникає з шаблонів і вибору, але її історія і графіки лишаються.</p>
          </div>
        )}
        {error && <p className="error">{error}</p>}
        <button className="btn primary" onClick={save}>
          {initial ? 'Зберегти' : 'Додати'}
        </button>
      </div>
    </Sheet>
  );
}
