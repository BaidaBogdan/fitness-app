import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import type { ExerciseInput, ProgramEntry } from '../lib/program';
import type { SessionPayload } from '../lib/workout';
import type { Api, Config } from './client';
import { applyOutbox, type Outbox } from './outbox';
import type { Bootstrap, FoodTargets } from './types';

export const AppContext = createContext<{
  cfg: Config;
  api: Api;
  outbox: Outbox;
  logout: () => void;
  switchUser: () => void;
} | null>(null);

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('AppContext missing');
  return ctx;
}

export const snapshotKey = (userId: string) => `fitness.snapshot.${userId}`;

function readSnapshot(userId: string): Bootstrap | undefined {
  try {
    return JSON.parse(localStorage.getItem(snapshotKey(userId)) || 'null') ?? undefined;
  } catch {
    return undefined;
  }
}

export function useOutboxState() {
  const { outbox } = useApp();
  return useSyncExternalStore(outbox.subscribe, outbox.getState);
}

/**
 * Усі дані юзера = останні дані з сервера + ще не відправлені зміни з черги.
 * Знімок з localStorage показується одразу (швидкий старт, офлайн).
 */
export function useBootstrap() {
  const { cfg, api } = useApp();
  const userId = cfg.userId!;
  const query = useQuery({
    queryKey: ['bootstrap', userId],
    queryFn: async () => {
      const data = await api.bootstrap();
      localStorage.setItem(snapshotKey(userId), JSON.stringify(data));
      return data;
    },
    initialData: () => readSnapshot(userId),
    initialDataUpdatedAt: 0,
    staleTime: 60_000
  });
  const { items } = useOutboxState();
  const data = useMemo(() => (query.data ? applyOutbox(query.data, items, userId) : undefined), [query.data, items, userId]);
  return { ...query, data };
}

export function useWrites() {
  const { outbox } = useApp();
  return useMemo(
    () => ({
      upsertWeight: (date: string, weight_kg: number) => outbox.enqueue({ kind: 'upsertWeight', date, weight_kg }),
      deleteWeight: (date: string) => outbox.enqueue({ kind: 'deleteWeight', date }),
      saveSession: (payload: SessionPayload) => outbox.enqueue({ kind: 'saveSession', payload }),
      deleteSession: (session_id: string) => outbox.enqueue({ kind: 'deleteSession', session_id }),
      upsertExercise: (exercise: ExerciseInput) => outbox.enqueue({ kind: 'upsertExercise', exercise }),
      saveProgram: (workout: string, items: ProgramEntry[]) => outbox.enqueue({ kind: 'saveProgram', workout, items }),
      upsertFoodTargets: (targets: FoodTargets, from_date: string) => outbox.enqueue({ kind: 'upsertFoodTargets', targets, from_date })
    }),
    [outbox]
  );
}
