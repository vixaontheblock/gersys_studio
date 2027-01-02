import { addDays, fromInstant, panamaNow, toInstant, type Range } from '../scripts/booking';
import type { Sql } from './db';
import { Refusal } from './http';
import { freeSlots, type WeekHours } from './slots';

export type Service = { id: number; category: string; name: string; note: string; minutes: number | null; price_cents: number | null; active: boolean; sort: number; professionals: number[] };
export type Professional = { id: number; name: string; active: boolean; sort: number; hours: WeekHours };

export const allServices = (sql: Sql) => sql<Service[]>`
  select s.id, s.category, s.name, s.note, s.minutes, s.price_cents, s.active, s.sort,
    coalesce(array_agg(sp.professional_id) filter (where sp.professional_id is not null), '{}') as professionals
  from services s left join service_professionals sp on sp.service_id = s.id group by s.id order by s.sort, s.id`;
export const allProfessionals = (sql: Sql) => sql<Professional[]>`select * from professionals order by sort, id`;
export const isOnline = async (sql: Sql) => (await sql`select value from settings where key = 'online'`)[0]?.value === true;

/** The chosen services, their total length, and who can do all of them. */
export async function plan(sql: Sql, ids: number[], professional: number) {
  const unique = [...new Set(ids)];
  if (!unique.length || unique.length > 6 || !unique.every(Number.isInteger)) throw new Refusal(400, 'Elige al menos un servicio.');
  const [services, professionals] = await Promise.all([allServices(sql), allProfessionals(sql)]);
  const chosen = services.filter(s => unique.includes(s.id) && s.active && s.minutes && s.professionals.length);
  if (chosen.length !== unique.length) throw new Refusal(400, 'Uno de los servicios ya no está disponible. Recarga la página.');
  const people = professionals.filter(p => p.active && (!professional || p.id === professional) && chosen.every(s => s.professionals.includes(p.id)));
  return {
    people,
    minutes: chosen.reduce((sum, s) => sum + s.minutes!, 0),
    items: chosen.map(s => ({ id: s.id, name: s.name, minutes: s.minutes, price_cents: s.price_cents })),
  };
}

/** Free start times by day, with the professionals who have each one. */
export async function availability(sql: Sql, people: Professional[], minutes: number, from: string, days: number) {
  const now = panamaNow();
  const busy = people.length ? await sql`select professional_id, starts_at, ends_at from appointments
    where status <> 'cancelled' and professional_id in ${sql(people.map(p => p.id))}
      and starts_at < ${toInstant(addDays(from, days), 0)} and ends_at > ${toInstant(from, 0)}` : [];
  const result: Record<string, Map<number, number[]>> = {};
  for (let i = 0; i < days; i++) {
    const iso = addDays(from, i), slots = new Map<number, number[]>();
    const midnight = toInstant(iso, 0).getTime();
    for (const person of people) {
      const ranges = busy.filter(b => b.professional_id === person.id)
        .map(b => [(b.starts_at - midnight) / 60_000, (b.ends_at - midnight) / 60_000] as Range);
      for (const start of freeSlots(iso, minutes, person.hours, ranges, now)) slots.set(start, [...slots.get(start) ?? [], person.id]);
    }
    if (slots.size) result[iso] = new Map([...slots].sort((a, b) => a[0] - b[0]));
  }
  return result;
}

/** An appointment as the browser receives it: Panama day and minutes instead of instants. */
export function present(row: any) {
  const start = fromInstant(row.starts_at);
  return { ...row, starts_at: undefined, ends_at: undefined, date: start.iso, start: start.minute, minutes: (row.ends_at - row.starts_at) / 60_000 };
}
