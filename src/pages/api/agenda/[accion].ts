// Public booking. Every route answers 503 until the salon turns online booking on.
import type { APIRoute } from 'astro';
import { addDays, isDate, panamaNow, toInstant } from '../../../scripts/booking';
import { allProfessionals, allServices, availability, isOnline, plan, present } from '../../../server/agenda';
import { dispatch, hash, limit, phone, Refusal, text, uuid, whole, type Handler } from '../../../server/http';
import { HORIZON_DAYS } from '../../../server/slots';

export const prerender = false;

const online = (handler: Handler): Handler => async (sql, context, body) => {
  if (!await isOnline(sql)) throw new Refusal(503, 'Las reservas en línea están en pausa.');
  return handler(sql, context, body);
};
const findOwn = async (sql: any, id: unknown) => {
  const [row] = await sql`select a.id, a.status, a.items, a.client_name, a.starts_at, a.ends_at, p.name as professional
    from appointments a join professionals p on p.id = a.professional_id where a.id = ${uuid(id)} and a.kind = 'booking'`;
  if (!row) throw new Refusal(404, 'No encontramos esa cita.');
  return present(row);
};

const handlers: Record<string, Handler> = {
  'GET catalogo': online(async sql => {
    const [services, professionals] = await Promise.all([allServices(sql), allProfessionals(sql)]);
    const people = professionals.filter(p => p.active).map(({ id, name }) => ({ id, name }));
    const working = new Set(people.map(p => p.id));
    return {
      professionals: people,
      services: services.filter(s => s.active).map(({ active, sort, ...s }) => ({ ...s, professionals: s.professionals.filter(id => working.has(id)) })),
    };
  }),

  'GET horas': online(async (sql, { url }) => {
    const from = url.searchParams.get('desde');
    const today = panamaNow().iso;
    if (!isDate(from) || from > addDays(today, HORIZON_DAYS)) throw new Refusal(400, 'Fecha no válida.');
    const { people, minutes } = await plan(sql, (url.searchParams.get('servicios') ?? '').split(',').map(Number), Number(url.searchParams.get('profesional')) || 0);
    const days = await availability(sql, people, minutes, from, 35);
    const last = addDays(today, HORIZON_DAYS);
    return { last, days: Object.fromEntries(Object.entries(days).filter(([iso]) => iso <= last).map(([iso, slots]) => [iso, [...slots.keys()]])) };
  }),

  'POST reservar': online(async (sql, context, body) => {
    const name = text(body.nombre, 'tu nombre', 60, true);
    const clientPhone = phone(body.telefono, true);
    const note = text(body.nota, 'la nota', 300);
    const minute = whole(body.hora, 'la hora', 0, 1439);
    const today = panamaNow().iso;
    if (!isDate(body.fecha) || body.fecha < today || body.fecha > addDays(today, HORIZON_DAYS)) throw new Refusal(400, 'Elige un día.');
    if (!Array.isArray(body.servicios)) throw new Refusal(400, 'Elige al menos un servicio.');
    await limit(sql, `reservar:${hash(context.clientAddress)}`, 10, 60);
    const [{ count }] = await sql`select count(*)::int as count from appointments
      where client_phone = ${clientPhone} and status = 'booked' and source = 'web' and starts_at > now()`;
    if (count >= 4) throw new Refusal(429, 'Ya tienes varias citas pendientes con ese teléfono. Escríbenos por WhatsApp para agregar otra.');

    const { people, minutes, items } = await plan(sql, body.servicios, Number(body.profesional) || 0);
    const free = (await availability(sql, people, minutes, body.fecha, 1))[body.fecha]?.get(minute) ?? [];
    // When anyone will do, the day's least busy person gets it.
    const load = free.length > 1 ? await sql`select professional_id, count(*)::int as count from appointments
      where status <> 'cancelled' and starts_at >= ${toInstant(body.fecha, 0)} and starts_at < ${toInstant(addDays(body.fecha, 1), 0)} group by 1` : [];
    const loadOf = (id: number) => load.find(l => l.professional_id === id)?.count ?? 0;
    for (const professional of [...free].sort((a, b) => loadOf(a) - loadOf(b))) {
      try {
        const [row] = await sql`insert into appointments (professional_id, source, items, client_name, client_phone, note, starts_at, ends_at)
          values (${professional}, 'web', ${sql.json(items as any)}, ${name}, ${clientPhone}, ${note}, ${toInstant(body.fecha, minute)}, ${toInstant(body.fecha, minute + minutes)}) returning id`;
        return findOwn(sql, row.id);
      } catch (error: any) {
        // Someone took this hour a moment ago. Try the next free person.
        if (error?.constraint_name !== 'no_double_booking') throw error;
      }
    }
    throw new Refusal(409, 'Esa hora se acaba de ocupar. Elige otra.');
  }),

  // The id is a random, unguessable key that only the client gets.
  'GET cita': (sql, { url }) => findOwn(sql, url.searchParams.get('id')),
  'POST cancelar': async (sql, _context, body) => {
    const [row] = await sql`update appointments set status = 'cancelled'
      where id = ${uuid(body.id)} and kind = 'booking' and status = 'booked' and starts_at > now() returning id`;
    if (!row) throw new Refusal(409, 'Esta cita ya no se puede cancelar desde aquí. Escríbenos por WhatsApp.');
    return findOwn(sql, row.id);
  },
};
export const ALL: APIRoute = context => dispatch(context, handlers);
