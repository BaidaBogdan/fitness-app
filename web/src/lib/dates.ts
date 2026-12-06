// Дати як рядки 'YYYY-MM-DD'; арифметика в UTC, щоб не залежати від часового поясу.

export type ISODate = string;

const DAY = 86_400_000;

export function toUTC(d: ISODate): number {
  const [y, m, day] = d.split('-').map(Number);
  return Date.UTC(y, m - 1, day);
}

export function fromUTC(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(d: ISODate, n: number): ISODate {
  return fromUTC(toUTC(d) + n * DAY);
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(a) - toUTC(b)) / DAY);
}

/** Понеділок тижня, до якого належить дата. */
export function weekStart(d: ISODate): ISODate {
  const dow = new Date(toUTC(d)).getUTCDay(); // 0 = нд
  return addDays(d, -((dow + 6) % 7));
}

/** Сьогодні за локальним часом пристрою. */
export function todayLocal(now = new Date()): ISODate {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

const MONTHS = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
const WEEKDAYS = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

export function formatShort(d: ISODate): string {
  const [, m, day] = d.split('-').map(Number);
  return `${day} ${MONTHS[m - 1]}`;
}

export function formatWithWeekday(d: ISODate): string {
  return `${WEEKDAYS[new Date(toUTC(d)).getUTCDay()]}, ${formatShort(d)}`;
}
