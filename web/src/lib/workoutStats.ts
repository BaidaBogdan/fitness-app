import type { ProgramItem, Session } from '../api/types';
import { addDays, type ISODate, weekStart } from './dates';

export interface WorkoutSummary {
  last: Session | null;
  next: string | null;
  thisWeek: number;
  last30: number;
}

/** Останнє тренування, наступний шаблон (по колу А → Б → …), к-сть за тиждень і 30 днів. */
export function summarizeWorkouts(sessions: Session[], program: ProgramItem[], today: ISODate): WorkoutSummary {
  const sorted = [...sessions].sort((a, b) => (a.date + a.created_at < b.date + b.created_at ? -1 : 1));
  const last = sorted[sorted.length - 1] ?? null;
  const templates = [...new Set(program.map((p) => p.workout))].sort((a, b) => a.localeCompare(b, 'uk'));
  let next: string | null = templates[0] ?? null;
  if (last && templates.length) {
    const i = templates.indexOf(last.workout);
    next = templates[(i + 1) % templates.length];
  }
  const ws = weekStart(today);
  const from30 = addDays(today, -29);
  return {
    last,
    next,
    thisWeek: sessions.filter((s) => s.date >= ws && s.date <= today).length,
    last30: sessions.filter((s) => s.date >= from30 && s.date <= today).length
  };
}
