import { useMemo } from 'react';
import { useApp, useBootstrap } from '../../api/hooks';
import { kg, signedKg, Stat } from '../../components/ui';
import { diffDays, formatWithWeekday, todayLocal } from '../../lib/dates';
import { summarize } from '../../lib/weightMetrics';
import { summarizeWorkouts } from '../../lib/workoutStats';
import type { Tab } from '../../App';
import { loadDraft } from '../workout/draftStore';

export function HomeScreen({ go }: { go: (t: Tab) => void }) {
  const { switchUser, cfg } = useApp();
  const inProgress = loadDraft(cfg.userId!);
  const { data, isFetching, error, refetch } = useBootstrap();
  const today = todayLocal();

  const weight = useMemo(
    () => summarize((data?.bodyWeight ?? []).map((r) => ({ date: r.date, weight_kg: r.weight_kg })), today),
    [data, today]
  );
  const workouts = useMemo(() => summarizeWorkouts(data?.sessions ?? [], data?.program ?? [], today), [data, today]);

  if (!data) {
    return (
      <div className="screen center pad">
        {error ? (
          <>
            <p className="error">{(error as Error).message}</p>
            <button className="btn" onClick={() => refetch()}>
              Спробувати ще
            </button>
          </>
        ) : (
          <p className="muted">Завантаження…</p>
        )}
      </div>
    );
  }

  const daysSince = workouts.last ? diffDays(today, workouts.last.date) : null;

  return (
    <div className="screen">
      <header className="screen-header">
        <div>
          <p className="muted small">{formatWithWeekday(today)}</p>
          <h1>Привіт, {data.user.name}</h1>
        </div>
        <button className="avatar" onClick={switchUser} aria-label="Змінити юзера">
          {data.user.name.slice(0, 1).toUpperCase()}
        </button>
      </header>
      {isFetching && <div className="sync">синхронізація…</div>}
      {error && <p className="error small center">Офлайн: показую збережені дані</p>}

      <section className={`card cta ${weight.todayLogged ? 'done' : ''}`} onClick={() => go('weight')}>
        <div>
          <h2>Вага сьогодні</h2>
          <p className="big">{weight.todayLogged ? kg(weight.latest!.weight_kg) : 'Не внесено'}</p>
        </div>
        <span className="chev">{weight.todayLogged ? '✓' : '+'}</span>
      </section>

      <section className="grid2">
        <Stat label="Середня тижня" value={kg(weight.thisWeek?.avg, 2)} sub={signedKg(weight.weekDelta, 2) + ' до мин.'} />
        <Stat label="Від старту" value={signedKg(weight.sinceStart)} sub={weight.start ? `старт ${kg(weight.start.weight_kg)}` : ''} />
      </section>

      <section className="card cta" onClick={() => go('workout')}>
        <div>
          <h2>{inProgress ? 'Тренування триває' : 'Наступне тренування'}</h2>
          <p className="big">
            {inProgress ? `Продовжити ${inProgress.workout}` : workouts.next ? `Тренування ${workouts.next}` : 'Немає програми'}
          </p>
          {workouts.last && (
            <p className="muted small">
              Останнє: {workouts.last.workout} · {formatWithWeekday(workouts.last.date)}
              {daysSince != null && daysSince > 0 && ` (${daysSince} дн. тому)`}
            </p>
          )}
        </div>
        <span className="chev">›</span>
      </section>

      <section className="grid2">
        <Stat label="Тренувань цього тижня" value={workouts.thisWeek} />
        <Stat label="За 30 днів" value={workouts.last30} />
      </section>
    </div>
  );
}
