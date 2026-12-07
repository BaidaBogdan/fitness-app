import { useMemo, useState } from 'react';
import { useWrites } from '../../api/hooks';
import type { Bootstrap } from '../../api/types';
import { todayLocal } from '../../lib/dates';
import { addToDraft, autoUpHint, type Draft, draftToPayload, missingFromTemplate, recentPerformances, shouldGoUp } from '../../lib/workout';
import { ExerciseForm } from '../program/ExerciseForm';
import { ExercisePicker } from '../program/ExercisePicker';
import { toast } from '../../components/Toast';
import { ExerciseCard } from './ExerciseCard';
import { loadRestPref, RestTimer } from './RestTimer';

export function SessionEditor({ data, draft, setDraft }: { data: Bootstrap; draft: Draft; setDraft: (d: Draft | null) => void }) {
  const writes = useWrites();
  const [restEnd, setRestEnd] = useState<number | null>(null);
  const [sheet, setSheet] = useState<null | { kind: 'pick' } | { kind: 'new'; name: string }>(null);
  const ids = draft.exercises.map((e) => e.exercise_id).join(',');

  const meta = useMemo(() => new Map(data.exercises.map((e) => [e.exercise_id, e])), [data.exercises]);
  const history = useMemo(
    () =>
      new Map(
        draft.exercises.map((ex) => [
          ex.exercise_id,
          recentPerformances(data, ex.exercise_id, { before: draft.date, excludeSessionId: draft.session_id }, 2)
        ])
      ),
    // історія не змінюється під час тренування; дата — може
    [data.sessions, data.sets, draft.date, draft.session_id, ids]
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
        const recent = history.get(ex.exercise_id) ?? [];
        const last = recent[0] ?? null;
        const goUp = shouldGoUp(last);
        return (
          <ExerciseCard
            key={ex.exercise_id}
            ex={ex}
            meta={m}
            last={last}
            goUp={goUp}
            autoUp={goUp ? null : autoUpHint(recent, ex, m?.unit ?? 'reps')}
            onChange={(next) => setDraft({ ...draft, exercises: draft.exercises.map((e, j) => (j === i ? next : e)) })}
            onSetDone={() => setRestEnd(Date.now() + loadRestPref() * 1000)}
            onRemove={ex.added && !ex.sets.some((s) => s.done) ? () => setDraft({ ...draft, exercises: draft.exercises.filter((_, j) => j !== i) }) : undefined}
          />
        );
      })}

      <button className="btn add-ex" onClick={() => setSheet({ kind: 'pick' })}>
        + Додати вправу
      </button>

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

      {sheet?.kind === 'pick' && (
        <ExercisePicker
          exercises={data.exercises}
          exclude={new Set(draft.exercises.map((e) => e.exercise_id))}
          suggested={missingFromTemplate(data, draft)}
          suggestedLabel={draft.existing ? 'Пропущені з шаблону' : 'З шаблону'}
          onPick={(id) => {
            setDraft(addToDraft(data, draft, id));
            setSheet(null);
          }}
          onCreate={(name) => setSheet({ kind: 'new', name })}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'new' && (
        <ExerciseForm
          defaultName={sheet.name}
          onSave={(ex) => {
            writes.upsertExercise(ex);
            // дані з черги ще не підтягнулись у `data` — додаємо вправу в чернетку напряму
            setDraft(addToDraft({ ...data, exercises: [...data.exercises, { ...ex, user_id: data.user.user_id }] }, draft, ex.exercise_id));
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}

const offlineNote = () => (navigator.onLine ? '' : ' · відправлю, коли буде мережа');
