import { useMemo, useState } from 'react';
import { useWrites } from '../../api/hooks';
import type { Bootstrap } from '../../api/types';
import { todayLocal } from '../../lib/dates';
import { type Draft, draftToPayload, lastPerformance, shouldGoUp } from '../../lib/workout';
import { toast } from '../../components/Toast';
import { ExerciseCard } from './ExerciseCard';
import { loadRestPref, RestTimer } from './RestTimer';

export function SessionEditor({ data, draft, setDraft }: { data: Bootstrap; draft: Draft; setDraft: (d: Draft | null) => void }) {
  const writes = useWrites();
  const [restEnd, setRestEnd] = useState<number | null>(null);

  const meta = useMemo(() => new Map(data.exercises.map((e) => [e.exercise_id, e])), [data.exercises]);
  const lasts = useMemo(
    () =>
      new Map(
        draft.exercises.map((ex) => [
          ex.exercise_id,
          lastPerformance(data, ex.exercise_id, { before: draft.date, excludeSessionId: draft.session_id })
        ])
      ),
    // історія не змінюється під час тренування; дата — може
    [data.sessions, data.sets, draft.date, draft.session_id]
  );

  const total = draft.exercises.reduce((n, e) => n + e.sets.length, 0);
  const done = draft.exercises.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);

  function finish() {
    const payload = draftToPayload(draft);
    if (!payload.exercises.length) {
      if (!confirm('Немає жодного виконаного підходу. Закрити без збереження?')) return;
      return setDraft(null);
    }
    if (done < total && !confirm(`Виконано ${done} з ${total} підходів. Зберегти як є?`)) return;
    writes.saveSession(payload);
    setDraft(null);
    window.scrollTo(0, 0);
    toast((draft.existing ? 'Зміни збережено' : 'Тренування збережено 💪') + offlineNote());
  }

  function cancel() {
    const msg = draft.existing ? 'Закрити без збереження змін?' : 'Скасувати тренування? Внесені дані буде втрачено.';
    if (done === 0 && !draft.existing) return setDraft(null);
    if (confirm(msg)) setDraft(null);
  }

  function remove() {
    if (!confirm('Видалити це тренування назавжди?')) return;
    writes.deleteSession(draft.session_id);
    setDraft(null);
    toast('Тренування видалено' + offlineNote());
  }

  return (
    <div className="screen editor">
      <header className="editor-header">
        <button className="btn link" onClick={cancel}>
          {draft.existing ? 'Закрити' : 'Скасувати'}
        </button>
        <div className="editor-title">
          <h1>Тренування {draft.workout}</h1>
          <input
            type="date"
            aria-label="Дата тренування"
            value={draft.date}
            max={todayLocal()}
            onChange={(e) => e.target.value && setDraft({ ...draft, date: e.target.value })}
          />
        </div>
        <span className="progress-pill">
          {done}/{total}
        </span>
      </header>

      {draft.exercises.map((ex, i) => {
        const m = meta.get(ex.exercise_id);
        const last = lasts.get(ex.exercise_id) ?? null;
        return (
          <ExerciseCard
            key={ex.exercise_id}
            ex={ex}
            meta={m}
            last={last}
            goUp={shouldGoUp(last, ex, m?.unit ?? 'reps')}
            onChange={(next) => setDraft({ ...draft, exercises: draft.exercises.map((e, j) => (j === i ? next : e)) })}
            onSetDone={() => setRestEnd(Date.now() + loadRestPref() * 1000)}
          />
        );
      })}

      <section className="card">
        <h2>Нотатки</h2>
        <textarea
          className="notes"
          value={draft.notes}
          placeholder="Самопочуття, що змінити наступного разу…"
          onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
        />
      </section>

      <button className="btn primary big" onClick={finish}>
        {draft.existing ? 'Зберегти зміни' : 'Завершити тренування'}
      </button>
      {draft.existing && (
        <button className="btn link danger" onClick={remove}>
          Видалити тренування
        </button>
      )}

      <RestTimer endAt={restEnd} setEndAt={setRestEnd} />
    </div>
  );
}

const offlineNote = () => (navigator.onLine ? '' : ' · відправлю, коли буде мережа');
