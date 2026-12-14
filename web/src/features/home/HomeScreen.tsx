import { Skeleton } from '../../components/ui';
import { useMemo } from 'react';
import { useApp, useBootstrap } from '../../api/hooks';
import { kg, signedKg, Stat } from '../../components/ui';
import { diffDays, formatShort, formatWithWeekday, todayLocal } from '../../lib/dates';
import { formatMetric, METRIC_LABEL, recentPrs, weeklyVolume } from '../../lib/progress';
import { summarize } from '../../lib/weightMetrics';
import { summarizeWorkouts } from '../../lib/workoutStats';
import type { Tab } from '../../App';
import { loadDraft } from '../workout/draftStore';
import { dayTotals, targetFor, targetHistory } from '../../lib/food';
import { KcalSummary, MacroLine } from '../food/FoodParts';
import { ClaudeButton } from '../food/ClaudeButton';

export function HomeScreen({ go, openSettings }: { go: (t: Tab, exerciseId?: string | null) => void; openSettings: () => void }) {
  const { cfg } = useApp();
  const inProgress = loadDraft(cfg.userId!);
  const { data, isFetching, error, refetch } = useBootstrap();
  const today = todayLocal();

  const weight = useMemo(
    () => summarize((data?.bodyWeight ?? []).map((r) => ({ date: r.date, weight_kg: r.weight_kg })), today),
    [data, today]
  );
  const workouts = useMemo(() => summarizeWorkouts(data?.sessions ?? [], data?.program ?? [], today), [data, today]);
  const volume = useMemo(() => (data ? weeklyVolume(data, today) : null), [data, today]);
  const prs = useMemo(() => (data ? recentPrs(data, today, 30) : []), [data, today]);
  const foodToday = useMemo(() => (data?.food ?? []).filter((r) => r.date === today), [data, today]);
  const foodTotals = useMemo(() => dayTotals(foodToday, today), [foodToday, today]);
  const foodTarget = useMemo(() => targetFor(targetHistory(data?.foodTargets), today), [data, today]);

  if (!data && !error) return <Skeleton />;
  if (!data) {
    return (
      <div className="screen center pad">
        <p className="error">{(error as Error).message}</p>
        <button className="btn" onClick={() => refetch()}>
          Спробувати ще
        </button>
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
        <button className="avatar" onClick={openSettings} aria-label="Налаштування">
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
        <Stat
          label="Середня тижня"
          value={kg(weight.thisWeek?.avg, 2)}
          sub={
            weight.weekDelta != null
              ? signedKg(weight.weekDelta, 2) + ' до мин.'
              : weight.lastWeek
                ? `минулого: ${kg(weight.lastWeek.avg, 2)}`
                : ''
          }
        />
        <Stat label="Від старту" value={signedKg(weight.sinceStart)} sub={weight.start ? `старт ${kg(weight.start.weight_kg)}` : ''} />
      </section>

      <section className="card cta food" onClick={() => go('food')}>
        <div className="row-between">
          <h2>Їжа сьогодні</h2>
          <ClaudeButton />
          <span className="chev">›</span>
        </div>
        {foodToday.length ? (
          <>
            <KcalSummary totals={foodTotals} targets={foodTarget} />
            <MacroLine totals={foodTotals} targets={foodTarget} />
          </>
        ) : (
          <p className="big">Ще нічого не записано</p>
        )}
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
        <Stat label="Тренувань цього тижня" value={workouts.thisWeek} sub={`за 30 днів: ${workouts.last30}`} />
        <Stat
          label="Тоннаж тижня"
          value={`${(volume?.thisWeek ?? 0).toLocaleString('uk')} кг`}
          sub={`минулого: ${(volume?.lastWeek ?? 0).toLocaleString('uk')} кг`}
        />
      </section>

      {prs.length > 0 && (
        <section className="card">
          <h2>🏆 Рекорди за 30 днів</h2>
          <ul className="pr-list">
            {prs.slice(0, 6).map((p) => (
              <li key={p.exercise.exercise_id} onClick={() => go('progress', p.exercise.exercise_id)}>
                <span className="pr-main">
                  <span>{p.exercise.name}</span>
                  <span className="muted small">
                    {METRIC_LABEL[p.metric]}: {formatMetric(p.metric, p.previous, p.kind)} → <b className="val">{formatMetric(p.metric, p.value, p.kind)}</b>
                  </span>
                </span>
                <span className="muted small nowrap">{formatShort(p.date)}</span>
              </li>
            ))}
          </ul>
          {prs.length > 6 && (
            <button className="btn link" onClick={() => go('progress')}>
              Усі вправи ›
            </button>
          )}
        </section>
      )}
    </div>
  );
}
