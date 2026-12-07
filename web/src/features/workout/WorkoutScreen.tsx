import { Skeleton } from '../../components/ui';
import { useMemo, useState } from 'react';
import { useApp, useBootstrap } from '../../api/hooks';
import type { Bootstrap } from '../../api/types';
import { formatWithWeekday, todayLocal } from '../../lib/dates';
import { buildDraft, draftFromSession, newSessionId, sessionStats } from '../../lib/workout';
import { summarizeWorkouts } from '../../lib/workoutStats';
import { useDraft } from './draftStore';
import { SessionEditor } from './SessionEditor';
import { ProgramScreen } from '../program/ProgramScreen';

export function WorkoutScreen() {
  const { cfg } = useApp();
  const { data } = useBootstrap();
  const [draft, setDraft] = useDraft(cfg.userId!);
  const [editing, setEditing] = useState(false);

  if (!data) return <Skeleton blocks={[44, 96, 96, 240]} />;
  if (draft) return <SessionEditor data={data} draft={draft} setDraft={setDraft} />;
  if (editing)
    return (
      <ProgramScreen
        data={data}
        onClose={() => {
          setEditing(false);
          window.scrollTo(0, 0);
        }}
      />
    );

  return (
    <WorkoutHome
      data={data}
      onEditProgram={() => {
        setEditing(true);
        window.scrollTo(0, 0);
      }}
      onStart={(workout) => {
        const date = todayLocal();
        setDraft(buildDraft(data, workout, date, newSessionId(cfg.userId!, date)));
        window.scrollTo(0, 0);
      }}
      onOpen={(id) => {
        setDraft(draftFromSession(data, id));
        window.scrollTo(0, 0);
      }}
    />
  );
}

function WorkoutHome({
  data,
  onStart,
  onOpen,
  onEditProgram
}: {
  data: Bootstrap;
  onStart: (w: string) => void;
  onOpen: (id: string) => void;
  onEditProgram: () => void;
}) {
  const today = todayLocal();
  const summary = useMemo(() => summarizeWorkouts(data.sessions, data.program, today), [data, today]);

  const templates = useMemo(() => {
    const names = [...new Set(data.program.map((p) => p.workout))].sort((a, b) => a.localeCompare(b, 'uk'));
    return names.map((w) => {
      const last = data.sessions.filter((s) => s.workout === w).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
      return { workout: w, count: data.program.filter((p) => p.workout === w).length, last };
    });
  }, [data]);

  const recent = useMemo(
    () => [...data.sessions].sort((a, b) => (a.date + a.created_at < b.date + b.created_at ? 1 : -1)).slice(0, 20),
    [data.sessions]
  );

  return (
    <div className="screen">
      <header className="screen-header">
        <h1>Тренування</h1>
        <button className="btn small-btn" onClick={onEditProgram}>
          Програма
        </button>
      </header>

      {templates.length === 0 && (
        <button className="card cta" onClick={onEditProgram}>
          <div>
            <h2>Програми ще немає</h2>
            <p className="muted small">Створи шаблон і додай вправи</p>
          </div>
          <span className="chev">›</span>
        </button>
      )}

      {templates.map((t) => (
        <button key={t.workout} className={`card start ${summary.next === t.workout ? 'next' : ''}`} onClick={() => onStart(t.workout)}>
          <div>
            <h2>{summary.next === t.workout ? 'Наступне' : 'Шаблон'}</h2>
            <p className="big">Тренування {t.workout}</p>
            <p className="muted small">
              {t.count} вправ{t.last ? ` · востаннє ${formatWithWeekday(t.last.date)}` : ''}
            </p>
          </div>
          <span className="go">Почати</span>
        </button>
      ))}

      {recent.length > 0 && (
        <section className="card">
          <h2>Історія</h2>
          <ul className="list">
            {recent.map((s) => {
              const st = sessionStats(data, s.session_id);
              return (
                <li key={s.session_id}>
                  <button className="list-row" onClick={() => onOpen(s.session_id)}>
                    <span>
                      <b>{s.workout}</b> · {formatWithWeekday(s.date)}
                    </span>
                    <span className="muted small">
                      {st.sets} підх · {st.tonnage.toLocaleString('uk')} кг
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
