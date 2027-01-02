// Booking rules shared by the website, the salon's panel and the server.
// Dates are plain YYYY-MM-DD strings and times are minutes after midnight, always in Panama
// (UTC-5 all year), so the visitor's own time zone never shifts a day.
export type Now = { iso: string; minute: number };
export type Range = [open: number, close: number];

const PANAMA = 5 * 3600_000;
const DAY = 86400_000;
const at = (iso: string) => new Date(iso + 'T00:00:00Z');

export function panamaNow(ms = Date.now()): Now {
  const d = new Date(ms - PANAMA);
  return { iso: d.toISOString().slice(0, 10), minute: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
export const toInstant = (iso: string, minute: number) => new Date(at(iso).getTime() + PANAMA + minute * 60_000);
export const fromInstant = (date: Date | string) => panamaNow(new Date(date).getTime());
export const addDays = (iso: string, days: number) => new Date(at(iso).getTime() + days * DAY).toISOString().slice(0, 10);
export const weekdayOf = (iso: string) => at(iso).getUTCDay();
export const isDate = (iso: unknown): iso is string =>
  typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(at(iso).getTime()) && at(iso).toISOString().startsWith(iso);

const format = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('es', { timeZone: 'UTC', ...options }).format(at(iso));
export const longDay = (iso: string) => format(iso, { weekday: 'long', day: 'numeric', month: 'long' });
export const monthName = (iso: string) => format(iso, { month: 'long' });

export function timeLabel(minute: number) {
  const hour = Math.floor(minute / 60);
  return `${hour % 12 || 12}:${String(minute % 60).padStart(2, '0')} ${hour < 12 ? 'a. m.' : 'p. m.'}`;
}
export function durationLabel(minutes: number) {
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return [hours && `${hours} h`, rest && `${rest} min`].filter(Boolean).join(' ');
}
export const priceLabel = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
export const list = (items: string[]) => new Intl.ListFormat('es', { type: 'conjunction' }).format(items);

/** The salon's opening hours by weekday, Sunday first. */
export const salonHours: Range[] = [[660, 960], [540, 1200], [540, 1140], [540, 1140], [540, 1140], [540, 1140], [540, 1140]];

/** Full hours that can be requested by WhatsApp. The last one is an hour before closing. */
export function hoursFor(iso: string, now: Now): number[] {
  const [open, close] = salonHours[iso ? weekdayOf(iso) : 2];
  const hours = Array.from({ length: (close - open) / 60 }, (_, i) => open / 60 + i);
  return iso === now.iso ? hours.filter(h => h * 60 > now.minute) : hours;
}

/** Five Monday-to-Sunday weeks starting with the one that holds `from`. */
export function calendarDays(from: string) {
  const monday = addDays(from, -((weekdayOf(from) + 6) % 7));
  return Array.from({ length: 35 }, (_, i) => addDays(monday, i));
}

export function buildMessage({ services, day, hour, name, note }: { services: string[]; day: string; hour: string; name: string; note: string }) {
  return [
    `Hola Gersys, vi sus servicios en su página web y me interesa reservar${services.length ? `: ${list(services)}` : ' una cita'}.`,
    '',
    `Día: ${day ? longDay(day) : 'cualquier día'}`,
    `Hora: ${hour ? timeLabel(Number(hour) * 60) : 'cualquier hora'}`,
    ...(name.trim() ? [`Nombre: ${name.trim()}`] : []),
    ...(note.trim() ? [`Nota: ${note.trim()}`] : []),
    '',
    '¿Me confirman disponibilidad y precio?',
  ].join('\n');
}
