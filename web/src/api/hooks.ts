import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import type { Api, Config } from './client';
import type { Bootstrap, BodyWeightRow } from './types';

export const AppContext = createContext<{ cfg: Config; api: Api; logout: () => void; switchUser: () => void } | null>(null);

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('AppContext missing');
  return ctx;
}

const snapshotKey = (userId: string) => `fitness.snapshot.${userId}`;

function readSnapshot(userId: string): Bootstrap | undefined {
  try {
    return JSON.parse(localStorage.getItem(snapshotKey(userId)) || 'null') ?? undefined;
  } catch {
    return undefined;
  }
}

/** Усі дані юзера. Останній знімок з localStorage показується одразу (швидкий старт, офлайн). */
export function useBootstrap() {
  const { cfg, api } = useApp();
  const userId = cfg.userId!;
  return useQuery({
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
}

function useBootstrapUpdater() {
  const qc = useQueryClient();
  const { cfg } = useApp();
  const key = ['bootstrap', cfg.userId];
  return {
    key,
    qc,
    update: (fn: (b: Bootstrap) => Bootstrap) => {
      const prev = qc.getQueryData<Bootstrap>(key);
      if (prev) {
        const next = fn(prev);
        qc.setQueryData(key, next);
        localStorage.setItem(snapshotKey(cfg.userId!), JSON.stringify(next));
      }
      return prev;
    }
  };
}

const withoutDate = (rows: BodyWeightRow[], date: string) => rows.filter((r) => r.date !== date);

export function useUpsertWeight() {
  const { api, cfg } = useApp();
  const { update, qc, key } = useBootstrapUpdater();
  return useMutation({
    mutationFn: ({ date, kg }: { date: string; kg: number }) => api.upsertWeight(date, kg),
    onMutate: ({ date, kg }) => {
      const prev = update((b) => ({
        ...b,
        bodyWeight: [...withoutDate(b.bodyWeight, date), { user_id: cfg.userId!, date, weight_kg: kg, updated_at: '' }]
      }));
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(key, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: key })
  });
}

export function useDeleteWeight() {
  const { api } = useApp();
  const { update, qc, key } = useBootstrapUpdater();
  return useMutation({
    mutationFn: (date: string) => api.deleteWeight(date),
    onMutate: (date) => ({ prev: update((b) => ({ ...b, bodyWeight: withoutDate(b.bodyWeight, date) })) }),
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(key, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: key })
  });
}
