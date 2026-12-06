import { Skeleton } from '../../components/ui';
import { useMemo, useState } from 'react';
import { useBootstrap } from '../../api/hooks';
import type { Bootstrap } from '../../api/types';
import { addDays, diffDays, formatShort, todayLocal } from '../../lib/dates';
import { type ExerciseOverview, exercisesOverview, formatMetric, metricsFor } from '../../lib/progress';
import { formatSets } from '../../lib/workout';
import { ExerciseDetail } from './ExerciseDetail';

export function ProgressScreen({ initialExercise = null }: { initialExercise?: string | null }) {
  const { data } = useBootstrap();
  const [openId, setOpenId] = useState<string | null>(initialExercise);

  if (!data) return <Skeleton blocks={[44, 360]} />;
  if (openId) return <ExerciseDetail data={data} exerciseId={openId} onBack={() => setOpenId(null)} />;
  return (
    <ExerciseList
      data={data}
      onOpen={(id) => {
        setOpenId(id);
        window.scrollTo(0, 0);
      }}
    />
  );
}

function ExerciseList({ data, onOpen }: { data: Bootstrap; onOpen: (id: string) => void }) {
  const today = todayLocal();
  const groups = useMemo(() => {
    const overview = exercisesOverview(data);
    const workoutOf = new Map<string, string>();
    [...data.program]
      .sort((a, b) => a.workout.localeCompare(b.workout, 'uk'))
      .forEach((p) => !workoutOf.has(p.exercise_id) && workoutOf.set(p.exercise_id, p.workout));
    const map = new Map<string, ExerciseOverview[]>();
    for (const o of overview) {
      const w = workoutOf.get(o.exercise.exercise_id);
      const title = w ? `Тренування ${w}` : 'Поза програмою';
      map.set(title, [...(map.get(title) ?? []), o]);
    }
    return [...map.entries()];
  }, [data]);

  return (
    <div className="screen">
      <header className="screen-header">
        <h1>Прогрес</h1>
      </header>
      {groups.length === 0 && <p className="muted center pad">Тут зʼявляться вправи після першого тренування.</p>}
      {groups.map(([title, items]) => (
        <section className="card" key={title}>
          <h2>{title}</h2>
          <ul className="list">
            {items.map((o) => {
              const freshPr = o.lastPrDate != null && o.lastPrDate >= addDays(today, -29);
              const ago = diffDays(today, o.last.date);
              return (
                <li key={o.exercise.exercise_id}>
                  <button className="list-row ex-row" onClick={() => onOpen(o.exercise.exercise_id)}>
                    <span className="ex-row-main">
                      <b>
                        {o.exercise.name} {freshPr && <span className="pr-badge" title="Рекорд за 30 днів">🏆</span>}
                      </b>
                      <span className="muted small">
                        {formatSets(o.last.sets, o.exercise.unit)} · {ago === 0 ? 'сьогодні' : formatShort(o.last.date)}
                      </span>
                    </span>
                    <span className={`delta ${o.change > 0 ? 'up' : o.change < 0 ? 'down' : ''}`}>
                      {deltaText(o)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function deltaText(o: ExerciseOverview): string {
  if (o.sessions < 2) return 'нова';
  if (o.change === 0) return '±0';
  const main = metricsFor(o.kind)[0];
  return `${o.change > 0 ? '▲ +' : '▼ −'}${formatMetric(main, Math.abs(o.change), o.kind)}`;
}
