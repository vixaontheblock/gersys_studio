// Booking rules. Dates are plain YYYY-MM-DD strings handled in UTC, so the visitor's own time zone never shifts a day.
export type Now = { iso: string; hour: number };

/** Current date and hour in Panama (UTC-5 all year). */
export function panamaNow(ms = Date.now()): Now {
  const d = new Date(ms - 5 * 3600_000);
  return { iso: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
}

const at = (iso: string) => new Date(iso + 'T00:00:00Z');
const format = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('es', { timeZone: 'UTC', ...options }).format(at(iso));
export const longDay = (iso: string) => format(iso, { weekday: 'long', day: 'numeric', month: 'long' });
export const hourLabel = (hour: number) => `${hour % 12 || 12}:00 ${hour < 12 ? 'a. m.' : 'p. m.'}`;

/** Hours that can be requested. The last one is an hour before closing. Mondays are closed. */
export function hoursFor(iso: string, now: Now): number[] {
  const weekday = iso ? at(iso).getUTCDay() : 2;
  if (weekday === 1) return [];
  const [open, close] = weekday === 0 ? [11, 16] : [9, 19];
  const hours = Array.from({ length: close - open }, (_, i) => open + i);
  return iso === now.iso ? hours.filter(h => h > now.hour) : hours;
}

/** Five Monday-to-Sunday weeks starting with the current one. */
export function days(now: Now) {
  const today = at(now.iso);
  const monday = today.getTime() - ((today.getUTCDay() + 6) % 7) * 86400_000;
  return Array.from({ length: 35 }, (_, i) => {
    const date = new Date(monday + i * 86400_000);
    const iso = date.toISOString().slice(0, 10);
    return { iso, number: date.getUTCDate(), month: format(iso, { month: 'long' }), open: iso >= now.iso && hoursFor(iso, now).length > 0 };
  });
}

const list = (items: string[]) => new Intl.ListFormat('es', { type: 'conjunction' }).format(items);

export function buildMessage({ services, day, hour, name, note }: { services: string[]; day: string; hour: string; name: string; note: string }) {
  return [
    `Hola Gersys, vi sus servicios en su página web y me interesa reservar${services.length ? `: ${list(services)}` : ' una cita'}.`,
    '',
    `Día: ${day ? longDay(day) : 'cualquier día'}`,
    `Hora: ${hour ? hourLabel(Number(hour)) : 'cualquier hora'}`,
    ...(name.trim() ? [`Nombre: ${name.trim()}`] : []),
    ...(note.trim() ? [`Nota: ${note.trim()}`] : []),
    '',
    '¿Me confirman disponibilidad y precio?',
  ].join('\n');
}
