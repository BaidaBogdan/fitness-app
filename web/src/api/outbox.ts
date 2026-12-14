import type { ExerciseInput, ProgramEntry } from '../lib/program';
import type { SessionPayload } from '../lib/workout';
import { ApiError, type Config, call } from './client';
import { targetHistory } from '../lib/food';
import type { Bootstrap, FoodTargets } from './types';

/**
 * Офлайн-черга записів. Кожна зміна спершу лягає сюди (localStorage),
 * одразу накладається на дані в UI, а на сервер відправляється при першій можливості.
 * Усі дії ідемпотентні (session_id генерує клієнт, вага — upsert по даті), тож повтори безпечні.
 */
export type OutboxOp =
  | { kind: 'saveSession'; payload: SessionPayload }
  | { kind: 'deleteSession'; session_id: string }
  | { kind: 'upsertWeight'; date: string; weight_kg: number }
  | { kind: 'deleteWeight'; date: string }
  | { kind: 'upsertExercise'; exercise: ExerciseInput }
  | { kind: 'saveProgram'; workout: string; items: ProgramEntry[] }
  | { kind: 'upsertFoodTargets'; targets: FoodTargets; from_date: string };

export interface OutboxItem {
  id: string;
  op: OutboxOp;
  createdAt: number;
}

export interface OutboxState {
  items: OutboxItem[];
  syncing: boolean;
  lastError: string | null;
}

// ---------- чисте накладання черги на дані ----------

export function applyOp(b: Bootstrap, op: OutboxOp, userId: string): Bootstrap {
  switch (op.kind) {
    case 'upsertWeight':
      return {
        ...b,
        bodyWeight: [...b.bodyWeight.filter((r) => r.date !== op.date), { user_id: userId, date: op.date, weight_kg: op.weight_kg, updated_at: '' }]
      };
    case 'deleteWeight':
      return { ...b, bodyWeight: b.bodyWeight.filter((r) => r.date !== op.date) };
    case 'upsertFoodTargets':
      return {
        ...b,
        foodTargets: [
          ...targetHistory(b.foodTargets).filter((r) => r.from_date !== op.from_date),
          { ...op.targets, user_id: userId, from_date: op.from_date, updated_at: '' }
        ].sort((x, y) => x.from_date.localeCompare(y.from_date))
      };
    case 'upsertExercise': {
      const row = { ...op.exercise, user_id: userId };
      const exists = b.exercises.some((e) => e.exercise_id === row.exercise_id);
      return { ...b, exercises: exists ? b.exercises.map((e) => (e.exercise_id === row.exercise_id ? row : e)) : [...b.exercises, row] };
    }
    case 'saveProgram':
      return {
        ...b,
        program: [
          ...b.program.filter((p) => p.workout !== op.workout),
          ...op.items.map((it, i) => ({ ...it, user_id: userId, workout: op.workout, order: i + 1 }))
        ]
      };
    case 'deleteSession': {
      const keep = <T extends { session_id: string }>(rows: T[]) => rows.filter((r) => r.session_id !== op.session_id);
      return { ...b, sessions: keep(b.sessions), sessionExercises: keep(b.sessionExercises), sets: keep(b.sets) };
    }
    case 'saveSession': {
      const { session, exercises } = op.payload;
      const id = session.session_id;
      const keep = <T extends { session_id: string }>(rows: T[]) => rows.filter((r) => r.session_id !== id);
      const prev = b.sessions.find((s) => s.session_id === id);
      return {
        ...b,
        sessions: [
          ...keep(b.sessions),
          { ...session, user_id: userId, source: prev?.source ?? 'app', created_at: prev?.created_at ?? new Date().toISOString() }
        ],
        sessionExercises: [
          ...keep(b.sessionExercises),
          ...exercises.map((e) => ({ session_id: id, exercise_id: e.exercise_id, order: e.order, plan_text: e.plan_text, next_hint: e.next_hint }))
        ],
        sets: [...keep(b.sets), ...exercises.flatMap((e) => e.sets.map((s) => ({ ...s, session_id: id, exercise_id: e.exercise_id })))]
      };
    }
  }
}

export function applyOutbox(b: Bootstrap, items: OutboxItem[], userId: string): Bootstrap {
  return items.reduce((acc, it) => applyOp(acc, it.op, userId), b);
}

// ---------- сховище ----------

const key = (userId: string) => `fitness.outbox.${userId}`;

function opToRequest(op: OutboxOp, userId: string): [string, object] {
  switch (op.kind) {
    case 'saveSession':
      return ['saveSession', { user_id: userId, ...op.payload }];
    case 'deleteSession':
      return ['deleteSession', { user_id: userId, session_id: op.session_id }];
    case 'upsertWeight':
      return ['upsertWeight', { user_id: userId, date: op.date, weight_kg: op.weight_kg }];
    case 'deleteWeight':
      return ['deleteWeight', { user_id: userId, date: op.date }];
    case 'upsertExercise':
      return ['upsertExercise', { user_id: userId, exercise: op.exercise }];
    case 'saveProgram':
      return ['saveProgram', { user_id: userId, workout: op.workout, items: op.items }];
    case 'upsertFoodTargets':
      return ['upsertFoodTargets', { user_id: userId, ...op.targets, from_date: op.from_date }];
  }
}

/** Новіша операція над тим самим обʼєктом витісняє старішу (менше запитів після офлайну). */
function sameTarget(a: OutboxOp, b: OutboxOp): boolean {
  return targetOf(a) === targetOf(b);
}

function targetOf(o: OutboxOp): string {
  switch (o.kind) {
    case 'saveSession':
      return `s:${o.payload.session.session_id}`;
    case 'deleteSession':
      return `s:${o.session_id}`;
    case 'upsertWeight':
    case 'deleteWeight':
      return `w:${o.date}`;
    case 'upsertExercise':
      return `e:${o.exercise.exercise_id}`;
    case 'saveProgram':
      return `p:${o.workout}`;
    case 'upsertFoodTargets':
      return `ft:${o.from_date}`;
  }
}

export function createOutbox(
  cfg: Config,
  hooks: { onItemSynced: (op: OutboxOp) => void; onSynced: () => void }
) {
  const userId = cfg.userId!;
  let state: OutboxState = { items: load(), syncing: false, lastError: null };
  const listeners = new Set<() => void>();

  function load(): OutboxItem[] {
    try {
      return JSON.parse(localStorage.getItem(key(userId)) || '[]');
    } catch {
      return [];
    }
  }
  function set(patch: Partial<OutboxState>) {
    state = { ...state, ...patch };
    localStorage.setItem(key(userId), JSON.stringify(state.items));
    listeners.forEach((l) => l());
  }

  async function flush() {
    if (state.syncing || !state.items.length) return;
    set({ syncing: true });
    let synced = false;
    try {
      while (state.items.length) {
        const item = state.items[0];
        const [action, params] = opToRequest(item.op, userId);
        try {
          await call(cfg, action, params);
          synced = true;
          hooks.onItemSynced(item.op); // спершу в кеш, щоб зміна не «мигнула» до перезавантаження даних
          set({ items: state.items.filter((x) => x.id !== item.id), lastError: null });
        } catch (e) {
          if (e instanceof ApiError && !/зʼєднання|JSON/.test(e.message)) {
            // сервер відхилив запит — повтор не допоможе, викидаємо, щоб не блокувати чергу
            set({ items: state.items.filter((x) => x.id !== item.id), lastError: `Не збережено: ${e.message}` });
          } else {
            set({ lastError: 'Офлайн — збережу, щойно буде зʼєднання' });
            break;
          }
        }
      }
    } finally {
      set({ syncing: false });
      if (synced) hooks.onSynced();
    }
  }

  function enqueue(op: OutboxOp) {
    const item: OutboxItem = { id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`, op, createdAt: Date.now() };
    // заміна стає на місце старої операції: порядок важливий (вправа має зʼявитись раніше, ніж шаблон з нею)
    const at = state.items.findIndex((x) => sameTarget(x.op, op));
    const rest = state.items.filter((x) => !sameTarget(x.op, op));
    set({ items: at < 0 ? [...rest, item] : [...rest.slice(0, at), item, ...rest.slice(at)] });
    void flush();
  }

  return {
    enqueue,
    flush,
    getState: () => state,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    }
  };
}

export type Outbox = ReturnType<typeof createOutbox>;
