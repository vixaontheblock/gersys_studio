import { salonHours, weekdayOf, type Now, type Range } from '../scripts/booking';

export const STEP = 30;
/** Nobody can book online for the next hour: the salon needs time to see it. */
export const NOTICE = 60;
export const HORIZON_DAYS = 90;

/** Weekday ("0" is Sunday) to working hours. A missing day is a day off. Null means the salon's hours. */
export type WeekHours = Record<string, Range> | null;

export function workingHours(hours: WeekHours, iso: string): Range | null {
  const weekday = weekdayOf(iso);
  return hours ? hours[weekday] ?? null : salonHours[weekday];
}

/** Start minutes where `duration` fits inside working hours without touching a busy range. */
export function freeSlots(iso: string, duration: number, hours: WeekHours, busy: Range[], now: Now): number[] {
  const range = workingHours(hours, iso);
  if (!range || iso < now.iso) return [];
  const earliest = iso === now.iso ? now.minute + NOTICE : 0;
  const slots: number[] = [];
  for (let start = range[0]; start + duration <= range[1]; start += STEP) {
    if (start >= earliest && !busy.some(([from, to]) => start < to && start + duration > from)) slots.push(start);
  }
  return slots;
}
