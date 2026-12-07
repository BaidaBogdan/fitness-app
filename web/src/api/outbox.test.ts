import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent: string[] = [];
let online = false;
vi.mock('./client', () => ({
  ApiError: class extends Error {},
  call: async (_cfg: unknown, action: string, params: { exercise?: { name: string }; workout?: string }) => {
    if (!online) throw new Error('offline');
    sent.push(`${action}:${params.exercise?.name ?? params.workout}`);
    return {};
  }
}));

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  sent.length = 0;
  online = false;
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
});

describe('outbox', () => {
  it('повторна зміна вправи лишається перед шаблоном, що на неї посилається', async () => {
    const { createOutbox } = await import('./outbox');
    const ob = createOutbox({ apiUrl: 'x', token: 't', userId: 'u1' } as never, { onItemSynced: () => {}, onSynced: () => {} });
    const exercise = { exercise_id: 'e1', name: 'Присід', muscles: '', unit: 'reps' as const, per_side: false, video_url: '', active: true };
    ob.enqueue({ kind: 'upsertExercise', exercise });
    ob.enqueue({ kind: 'saveProgram', workout: 'А', items: [{ exercise_id: 'e1', plan_sets: 3, plan_target: 12, plan_text: '3×12' }] });
    ob.enqueue({ kind: 'upsertExercise', exercise: { ...exercise, name: 'Присід зі штангою' } });
    ob.enqueue({ kind: 'saveProgram', workout: 'А', items: [] });
    await new Promise((r) => setTimeout(r, 0));
    expect(ob.getState().items.map((i) => i.op.kind)).toEqual(['upsertExercise', 'saveProgram']);
    online = true;
    await ob.flush();
    expect(sent).toEqual(['upsertExercise:Присід зі штангою', 'saveProgram:А']);
  });
});
