import type { Bootstrap, BodyWeightRow, User } from './types';

export interface Config {
  apiUrl: string;
  token: string;
  userId?: string;
}

const CONFIG_KEY = 'fitness.config';

export function loadConfig(): Config | null {
  try {
    const c = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null');
    return c && c.apiUrl && c.token ? c : null;
  } catch {
    return null;
  }
}

export function saveConfig(c: Config | null) {
  if (c) localStorage.setItem(CONFIG_KEY, JSON.stringify(c));
  else localStorage.removeItem(CONFIG_KEY);
}

export class ApiError extends Error {}

/** Apps Script: POST з text/plain (без CORS preflight), JSON у тілі. */
export async function call<T>(cfg: Pick<Config, 'apiUrl' | 'token'>, action: string, params: object = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(cfg.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: cfg.token, action, ...params }),
      redirect: 'follow'
    });
  } catch {
    throw new ApiError('Немає зʼєднання з сервером');
  }
  let json: { ok: boolean; data?: T; error?: string };
  try {
    json = await res.json();
  } catch {
    throw new ApiError(`Сервер повернув не JSON (HTTP ${res.status}). Перевір URL розгортання.`);
  }
  if (!json.ok) throw new ApiError(json.error || 'Невідома помилка');
  return json.data as T;
}

export function createApi(cfg: Config) {
  const userId = cfg.userId!;
  return {
    bootstrap: () => call<Bootstrap>(cfg, 'bootstrap', { user_id: userId }),
    upsertWeight: (date: string, weight_kg: number) =>
      call<BodyWeightRow>(cfg, 'upsertWeight', { user_id: userId, date, weight_kg }),
    deleteWeight: (date: string) => call<{ deleted: boolean }>(cfg, 'deleteWeight', { user_id: userId, date })
  };
}

export const fetchUsers = (cfg: Pick<Config, 'apiUrl' | 'token'>) => call<User[]>(cfg, 'users');

export type Api = ReturnType<typeof createApi>;
