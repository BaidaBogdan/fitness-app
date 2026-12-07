import { useMemo, useState } from 'react';
import { useWrites } from '../../api/hooks';
import type { Bootstrap, Exercise } from '../../api/types';
import { toast } from '../../components/Toast';
import {
  defaultEntry,
  type ExerciseInput,
  moveItem,
  nextTemplateName,
  planText,
  type ProgramEntry,
  templateEntries,
  templateNames,
  templatesWith
} from '../../lib/program';
import { ExerciseForm } from './ExerciseForm';
import { ExercisePicker } from './ExercisePicker';

type SheetState = null | { kind: 'pick' } | { kind: 'new'; name: string; addToTemplate: boolean } | { kind: 'edit'; ex: Exercise };

/**
 * Редактор програми: шаблони (А, Б…), склад і порядок вправ, план; бібліотека вправ.
 * Кожна зміна одразу йде в чергу записів (працює офлайн, повторні зміни зливаються в один запит).
 */
export function ProgramScreen({ data, onClose }: { data: Bootstrap; onClose: () => void }) {
  const writes = useWrites();
  const names = templateNames(data);
  const [drafts, setDrafts] = useState<string[]>([]); // нові шаблони, поки в них немає вправ
  const all = [...names, ...drafts.filter((n) => !names.includes(n))];
  const [picked, setPicked] = useState<string | null>(all[0] ?? null);
  const workout = picked && all.includes(picked) ? picked : all[0] ?? null;
  const entries = useMemo(() => (workout ? templateEntries(data, workout) : []), [data, workout]);
  const meta = useMemo(() => new Map(data.exercises.map((e) => [e.exercise_id, e])), [data.exercises]);
  const [open, setOpen] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetState>(null);

  const save = (next: ProgramEntry[]) => workout && writes.saveProgram(workout, next);

  function addTemplate() {
    const name = prompt('Назва нового шаблону', nextTemplateName(all))?.trim();
    if (!name) return;
    if (name.length > 20) return toast('Задовга назва (до 20 символів)');
    if (all.includes(name)) return setPicked(name);
    setDrafts([...drafts, name]);
    setPicked(name);
  }

  function deleteTemplate() {
    if (!workout) return;
    if (entries.length && !confirm(`Видалити шаблон «${workout}»? Минулі тренування лишаться в історії.`)) return;
    if (entries.length) save([]);
    setDrafts(drafts.filter((n) => n !== workout));
    setPicked(all.find((n) => n !== workout) ?? null);
  }

  function addExercise(id: string) {
    const ex = meta.get(id);
    if (!ex || entries.some((e) => e.exercise_id === id)) return;
    save([...entries, defaultEntry(ex)]);
    setOpen(id);
  }

  /** Збереження вправи; вимкнена — зникає з шаблонів, зміна типу — оновлює текст плану. */
  function saveExercise(ex: ExerciseInput, prev?: Exercise) {
    writes.upsertExercise(ex);
    const deactivated = prev?.active && !ex.active;
    const reshaped = prev && (prev.unit !== ex.unit || prev.per_side !== ex.per_side);
    if (prev && (deactivated || reshaped)) {
      for (const w of templatesWith(data, ex.exercise_id)) {
        const list = templateEntries(data, w);
        writes.saveProgram(
          w,
          deactivated
            ? list.filter((e) => e.exercise_id !== ex.exercise_id)
            : list.map((e) => (e.exercise_id === ex.exercise_id ? { ...e, plan_text: planText(e.plan_text, e.plan_sets, e.plan_target, ex.unit, ex.per_side) } : e))
        );
      }
    }
  }

  const library = useMemo(
    () => [...data.exercises].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'uk')),
    [data.exercises]
  );

  return (
    <div className="screen">
      <header className="detail-header">
        <button className="btn link back" onClick={onClose}>‹ Тренування</button>
        <h1>Програма</h1>
      </header>

      <div className="tpl-tabs" role="tablist">
        {all.map((n) => (
          <button key={n} role="tab" aria-selected={n === workout} className={n === workout ? 'active' : ''} onClick={() => (setPicked(n), setOpen(null))}>
            {n}
          </button>
        ))}
        <button className="add" onClick={addTemplate}>+ Шаблон</button>
      </div>

      {workout ? (
        <section className="card">
          <div className="row-between">
            <h2>Тренування {workout}</h2>
            <span className="muted small">{entries.length} вправ</span>
          </div>
          {entries.length === 0 && <p className="muted small">Шаблон порожній — додай першу вправу.</p>}
          <ul className="list prog-list">
            {entries.map((e, i) => (
              <ProgramRow
                key={e.exercise_id}
                no={i + 1}
                entry={e}
                ex={meta.get(e.exercise_id)}
                open={open === e.exercise_id}
                first={i === 0}
                last={i === entries.length - 1}
                onToggle={() => setOpen(open === e.exercise_id ? null : e.exercise_id)}
                onMove={(dir) => save(moveItem(entries, i, dir))}
                onChange={(next) => save(entries.map((x, j) => (j === i ? next : x)))}
                onRemove={() => {
                  save(entries.filter((_, j) => j !== i));
                  setOpen(null);
                }}
                onEdit={() => {
                  const ex = meta.get(e.exercise_id);
                  if (ex) setSheet({ kind: 'edit', ex });
                }}
              />
            ))}
          </ul>
          <div className="row-between top8">
            <button className="btn link pad0" onClick={() => setSheet({ kind: 'pick' })}>
              + Додати вправу
            </button>
            <button className="btn link danger" onClick={deleteTemplate}>
              Видалити шаблон
            </button>
          </div>
        </section>
      ) : (
        <p className="muted center pad">Шаблонів ще немає. Створи перший — «+ Шаблон».</p>
      )}

      <section className="card">
        <div className="row-between">
          <h2>Усі вправи</h2>
          <button className="btn link pad0" onClick={() => setSheet({ kind: 'new', name: '', addToTemplate: false })}>
            + Нова
          </button>
        </div>
        <ul className="list">
          {library.map((ex) => {
            const tpl = templatesWith(data, ex.exercise_id);
            return (
              <li key={ex.exercise_id}>
                <button className={`list-row ${ex.active ? '' : 'inactive'}`} onClick={() => setSheet({ kind: 'edit', ex })}>
                  <span>
                    {ex.name}
                    <span className="muted small block">{[ex.muscles, ex.unit === 'sec' ? 'на час' : ''].filter(Boolean).join(' · ') || ' '}</span>
                  </span>
                  <span className="muted small">{ex.active ? tpl.join(' · ') || '—' : 'вимкнена'}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {sheet?.kind === 'pick' && (
        <ExercisePicker
          exercises={data.exercises}
          exclude={new Set(entries.map((e) => e.exercise_id))}
          onPick={(id) => {
            addExercise(id);
            setSheet(null);
          }}
          onCreate={(name) => setSheet({ kind: 'new', name, addToTemplate: true })}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'new' && (
        <ExerciseForm
          defaultName={sheet.name}
          onSave={(ex) => {
            saveExercise(ex);
            if (sheet.addToTemplate && workout) {
              save([...entries, defaultEntry(ex)]);
              setOpen(ex.exercise_id);
            }
            setSheet(null);
            toast(`Додано «${ex.name}»`);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'edit' && (
        <ExerciseForm
          initial={sheet.ex}
          inTemplates={templatesWith(data, sheet.ex.exercise_id)}
          onSave={(ex) => {
            saveExercise(ex, sheet.ex);
            setSheet(null);
            toast('Вправу збережено');
          }}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}

function ProgramRow({
  no,
  entry,
  ex,
  open,
  first,
  last,
  onToggle,
  onMove,
  onChange,
  onRemove,
  onEdit
}: {
  no: number;
  entry: ProgramEntry;
  ex: Exercise | undefined;
  open: boolean;
  first: boolean;
  last: boolean;
  onToggle: () => void;
  onMove: (dir: -1 | 1) => void;
  onChange: (e: ProgramEntry) => void;
  onRemove: () => void;
  onEdit: () => void;
}) {
  const unit = ex?.unit ?? 'reps';
  const set = (patch: Partial<Pick<ProgramEntry, 'plan_sets' | 'plan_target'>>) => {
    const sets = patch.plan_sets !== undefined ? patch.plan_sets : entry.plan_sets;
    const target = patch.plan_target !== undefined ? patch.plan_target : entry.plan_target;
    onChange({ ...entry, plan_sets: sets, plan_target: target, plan_text: planText(entry.plan_text, sets, target, unit, ex?.per_side) });
  };

  return (
    <li className={`prog-row ${open ? 'open' : ''}`}>
      <div className="prog-line">
        <button className="prog-main" onClick={onToggle} aria-expanded={open}>
          <span className="prog-no">{no}</span>
          <span>
            <b>{ex?.name ?? 'Невідома вправа'}</b>
            <span className="muted small block">
              {entry.plan_text || 'без плану'}
              {ex && !ex.active ? ' · вимкнена' : ''}
            </span>
          </span>
        </button>
        <span className="prog-move">
          <button aria-label="Вище" disabled={first} onClick={() => onMove(-1)}>↑</button>
          <button aria-label="Нижче" disabled={last} onClick={() => onMove(1)}>↓</button>
        </span>
      </div>
      {open && (
        <div className="prog-edit">
          <Stepper label="Підходи" value={entry.plan_sets} min={1} max={10} onChange={(v) => set({ plan_sets: v })} />
          <Stepper
            label={unit === 'sec' ? 'Секунди' : 'Повтори'}
            value={entry.plan_target}
            min={1}
            max={unit === 'sec' ? 600 : 100}
            step={unit === 'sec' ? 5 : 1}
            onChange={(v) => set({ plan_target: v })}
          />
          <div className="row-between">
            <button className="btn link pad0" onClick={onEdit}>Редагувати вправу</button>
            <button className="btn link danger" onClick={onRemove}>Прибрати з шаблону</button>
          </div>
        </div>
      )}
    </li>
  );
}

function Stepper({
  label,
  value,
  min,
  max,
  step = 1,
  onChange
}: {
  label: string;
  value: number | null;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number | null) => void;
}) {
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  return (
    <div className="stepper-row">
      <span>{label}</span>
      <span className="stepper">
        <button aria-label={`${label}: менше`} onClick={() => onChange(clamp((value ?? min + step) - step))}>−</button>
        <input
          aria-label={label}
          inputMode="numeric"
          value={value ?? ''}
          onChange={(e) => {
            const t = e.target.value.replace(/\D/g, '');
            onChange(t ? clamp(Number(t)) : null);
          }}
        />
        <button aria-label={`${label}: більше`} onClick={() => onChange(clamp((value ?? min - step) + step))}>+</button>
      </span>
    </div>
  );
}
