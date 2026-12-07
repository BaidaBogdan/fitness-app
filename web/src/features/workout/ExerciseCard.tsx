import type { Exercise } from '../../api/types';
import { formatShort } from '../../lib/dates';
import { type AutoUp, type DraftExercise, type DraftSet, formatSets, type LastPerformance, parseNum } from '../../lib/workout';

interface Props {
  ex: DraftExercise;
  meta: Exercise | undefined;
  last: LastPerformance | null;
  goUp: boolean;
  /** автоматична підказка (план виконано двічі поспіль); показується, лише коли нема ручного «Ап» */
  autoUp?: AutoUp | null;
  onChange: (ex: DraftExercise) => void;
  onSetDone: () => void;
  /** прибрати вправу з тренування (лише для доданих вручну й ще не виконаних) */
  onRemove?: () => void;
}

export function ExerciseCard({ ex, meta, last, goUp, autoUp, onChange, onSetDone, onRemove }: Props) {
  const unit = meta?.unit ?? 'reps';
  const doneCount = ex.sets.filter((s) => s.done).length;
  const allDone = doneCount === ex.sets.length;

  /** Підказка в полі повторів: минулий результат для цього підходу, інакше ціль плану. */
  const hintFor = (i: number) => {
    const ls = last?.sets[i];
    if (ls) return String(ls.value);
    return ex.plan_target != null ? String(ex.plan_target) : '';
  };

  function setSet(i: number, patch: Partial<DraftSet>) {
    const sets = ex.sets.map((s, j) => {
      if (j === i) return { ...s, ...patch };
      // зміна ваги тягне за собою наступні ще не виконані підходи з тією ж вагою
      if (patch.weight_kg !== undefined && j > i && !s.done && s.weight_kg === ex.sets[i].weight_kg) {
        return { ...s, weight_kg: patch.weight_kg };
      }
      return s;
    });
    onChange({ ...ex, sets });
  }

  function toggleDone(i: number) {
    const s = ex.sets[i];
    if (s.done) return setSet(i, { done: false });
    const value = parseNum(s.value) != null ? s.value : hintFor(i);
    if (parseNum(value) == null) return; // нема чого зарахувати
    setSet(i, { value, done: true });
    onSetDone();
  }

  function addSet() {
    const prev = ex.sets[ex.sets.length - 1];
    onChange({ ...ex, sets: [...ex.sets, { weight_kg: prev?.weight_kg ?? '', value: '', done: false }] });
  }

  function removeSet() {
    if (ex.sets.length <= 1) return;
    onChange({ ...ex, sets: ex.sets.slice(0, -1) });
  }

  return (
    <section className={`card exercise ${allDone ? 'complete' : ''}`}>
      <div className="ex-head">
        <div>
          <h3>{meta?.name ?? 'Невідома вправа'}</h3>
          {meta?.muscles && <p className="muted small">{meta.muscles}</p>}
        </div>
        <span className="ex-actions">
          {meta?.video_url && (
            <a className="video" href={meta.video_url} target="_blank" rel="noreferrer" aria-label="Відео техніки">
              ▶
            </a>
          )}
          {onRemove && (
            <button className="video remove" aria-label="Прибрати вправу з тренування" onClick={onRemove}>
              ✕
            </button>
          )}
        </span>
      </div>

      <p className="ex-meta">
        {ex.plan_text && <span className="chip">{ex.plan_text}</span>}
        {last ? (
          <span className="muted">
            {formatShort(last.date)}: {formatSets(last.sets, unit)}
            {last.sets[0]?.weight_note ? ` + ${last.sets[0].weight_note}` : ''}
          </span>
        ) : (
          <span className="muted">вперше</span>
        )}
      </p>
      {goUp && <p className="up-hint">⬆ Минулого разу позначено «Ап» — спробуй більшу вагу</p>}
      {autoUp && <p className="up-hint auto">{autoUpText(autoUp)}</p>}

      <div className="sets">
        <div className="sets-head">
          <span>#</span>
          <span>кг</span>
          <span>{unit === 'sec' ? 'сек' : 'повт'}</span>
          <span />
        </div>
        {ex.sets.map((s, i) => (
          <div key={i} className={`set-row ${s.done ? 'done' : ''}`}>
            <span className="set-no">{i + 1}</span>
            <input
              aria-label={`Вага, підхід ${i + 1}`}
              inputMode="decimal"
              value={s.weight_kg}
              placeholder="0"
              onChange={(e) => setSet(i, { weight_kg: e.target.value })}
            />
            <input
              aria-label={`${unit === 'sec' ? 'Секунди' : 'Повтори'}, підхід ${i + 1}`}
              inputMode="numeric"
              value={s.value}
              placeholder={hintFor(i)}
              onChange={(e) => setSet(i, { value: e.target.value })}
            />
            <button className="check" aria-label={`Підхід ${i + 1} виконано`} aria-pressed={s.done} onClick={() => toggleDone(i)}>
              ✓
            </button>
          </div>
        ))}
      </div>

      <div className="ex-foot">
        <button className="btn link" onClick={addSet}>
          + підхід
        </button>
        {ex.sets.length > 1 && !ex.sets[ex.sets.length - 1].done && (
          <button className="btn link muted-link" onClick={removeSet}>
            − підхід
          </button>
        )}
        <button
          className={`chip-btn ${ex.next_hint === 'up' ? 'on' : ''}`}
          onClick={() => onChange({ ...ex, next_hint: ex.next_hint === 'up' ? '' : 'up' })}
          aria-pressed={ex.next_hint === 'up'}
        >
          ⬆ Ап наступного разу
        </button>
      </div>
      <input
        className="note-input"
        aria-label="Примітка до ваги"
        value={ex.weight_note}
        placeholder="Примітка (резинка, хват…)"
        onChange={(e) => onChange({ ...ex, weight_note: e.target.value })}
      />
    </section>
  );
}

const kg = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

function autoUpText(a: AutoUp): string {
  const head = '↗ План виконано 2 рази поспіль — ';
  if (a.kind === 'weight') return `${head}спробуй ${kg(a.to)} кг (+${kg(a.step)})`;
  if (a.kind === 'sec') return `${head}спробуй довше`;
  return `${head}спробуй більше повторів або обтяження`;
}
