// The salon's panel. Every route except the sign-in needs a session.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { APIContext, APIRoute } from 'astro';
import { addDays, isDate, toInstant } from '../../../scripts/booking';
import { allProfessionals, allServices, isOnline, present } from '../../../server/agenda';
import type { Sql } from '../../../server/db';
import { dispatch, hash, limit, phone, Refusal, text, uuid, whole, type Handler } from '../../../server/http';

export const prerender = false;

const COOKIE = 'gersys_panel';
const DAYS = 30;
const cookieOptions = { path: '/api/panel/', httpOnly: true, sameSite: 'strict', secure: import.meta.env.PROD } as const;

const signedIn = (handler: Handler): Handler => async (sql, context, body) => {
  const token = context.cookies.get(COOKIE)?.value;
  const [session] = token ? await sql`select 1 from sessions where token_hash = ${hash(token)} and expires_at > now()` : [];
  if (!session) throw new Refusal(401, 'Entra con la clave del salón.');
  return handler(sql, context, body);
};

const appointments = (sql: Sql, where: any) => sql`select id, professional_id, kind, status, source, items, client_name, client_phone, note, starts_at, ends_at
  from appointments ${where}`;

async function when(sql: Sql, body: Record<string, any>) {
  if (!isDate(body.fecha)) throw new Refusal(400, 'Elige un día.');
  const start = whole(body.hora, 'la hora', 0, 1439), minutes = whole(body.minutos, 'la duración', 5, 1440);
  return { starts: toInstant(body.fecha, start), ends: toInstant(body.fecha, start + minutes) };
}
async function itemsFor(sql: Sql, ids: unknown) {
  if (!Array.isArray(ids) || !ids.length) throw new Refusal(400, 'Elige al menos un servicio.');
  const chosen = (await allServices(sql)).filter(s => ids.includes(s.id));
  if (!chosen.length) throw new Refusal(400, 'Elige al menos un servicio.');
  return chosen.map(s => ({ id: s.id, name: s.name, minutes: s.minutes, price_cents: s.price_cents }));
}

const handlers: Record<string, Handler> = {
  'POST entrar': async (sql, { clientAddress, cookies }: APIContext, body) => {
    const expected = process.env.ADMIN_PASSWORD;
    if (!expected || expected.length < 12) throw new Refusal(503, 'Falta configurar ADMIN_PASSWORD en Vercel, con 12 caracteres o más.');
    await limit(sql, `entrar:${hash(clientAddress)}`, 8, 15);
    const given = Buffer.from(hash(String(body.clave ?? '')));
    if (!timingSafeEqual(given, Buffer.from(hash(expected)))) throw new Refusal(401, 'La clave no es correcta.');
    const token = randomBytes(32).toString('base64url');
    await sql`delete from sessions where expires_at < now()`;
    await sql`insert into sessions values (${hash(token)}, now() + ${DAYS} * interval '1 day')`;
    cookies.set(COOKIE, token, { ...cookieOptions, maxAge: DAYS * 86400 });
  },
  'POST salir': async (sql, { cookies }) => {
    const token = cookies.get(COOKIE)?.value;
    if (token) await sql`delete from sessions where token_hash = ${hash(token)}`;
    cookies.delete(COOKIE, cookieOptions);
  },

  'GET datos': signedIn(async sql => {
    const [services, professionals, online] = await Promise.all([allServices(sql), allProfessionals(sql), isOnline(sql)]);
    return { services, professionals, online };
  }),
  'GET dia': signedIn(async (sql, { url }) => {
    const date = url.searchParams.get('fecha');
    if (!isDate(date)) throw new Refusal(400, 'Fecha no válida.');
    return (await appointments(sql, sql`where status <> 'cancelled' and starts_at < ${toInstant(addDays(date, 1), 0)} and ends_at > ${toInstant(date, 0)} order by starts_at`)).map(present);
  }),
  'GET buscar': signedIn(async (sql, { url }) => {
    const query = text(url.searchParams.get('q'), 'la búsqueda', 60, true);
    const like = (s: string) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;
    const digits = query.replace(/\D/g, '');
    return (await appointments(sql, sql`where kind = 'booking' and (client_name ilike ${like(query)} ${digits.length > 2 ? sql`or client_phone like ${like(digits)}` : sql``})
      order by starts_at desc limit 40`)).map(present);
  }),

  'POST cita': signedIn(async (sql, _context, body) => {
    const { starts, ends } = await when(sql, body);
    const note = text(body.nota, 'la nota', 300);
    if (body.tipo === 'bloqueo') {
      // Closing for everyone is one block per person, all or none.
      const people = body.profesional ? [whole(body.profesional, 'el profesional', 1, 1e9)] : (await allProfessionals(sql)).filter(p => p.active).map(p => p.id);
      await sql.begin(async tx => {
        for (const id of people) await tx`insert into appointments (professional_id, kind, note, starts_at, ends_at) values (${id}, 'block', ${note}, ${starts}, ${ends})`;
      });
      return;
    }
    const items = await itemsFor(sql, body.servicios);
    await sql`insert into appointments (professional_id, items, client_name, client_phone, note, starts_at, ends_at) values
      (${whole(body.profesional, 'el profesional', 1, 1e9)}, ${sql.json(items as any)}, ${text(body.nombre, 'el nombre', 60, true)}, ${phone(body.telefono, false)}, ${note}, ${starts}, ${ends})`;
  }),
  'POST mover': signedIn(async (sql, _context, body) => {
    const { starts, ends } = await when(sql, body);
    const [row] = await sql`update appointments set starts_at = ${starts}, ends_at = ${ends}, professional_id = ${whole(body.profesional, 'el profesional', 1, 1e9)},
      note = ${text(body.nota, 'la nota', 300)} where id = ${uuid(body.id)} and status <> 'cancelled' returning id`;
    if (!row) throw new Refusal(404, 'No encontramos esa cita.');
  }),
  'POST estado': signedIn(async (sql, _context, body) => {
    if (!['booked', 'done', 'no_show', 'cancelled'].includes(body.estado)) throw new Refusal(400, 'Estado no válido.');
    const [row] = await sql`update appointments set status = ${body.estado} where id = ${uuid(body.id)} returning id`;
    if (!row) throw new Refusal(404, 'No encontramos esa cita.');
  }),

  'POST servicio': signedIn(async (sql, _context, body) => {
    const row = {
      name: text(body.name, 'el nombre', 80, true), category: text(body.category, 'la categoría', 40, true), note: text(body.note, 'la nota', 120),
      minutes: body.minutes === null ? null : whole(body.minutes, 'la duración', 5, 720),
      price_cents: body.price_cents === null ? null : whole(body.price_cents, 'el precio', 0, 1_000_000), active: body.active !== false,
    };
    const people: number[] = Array.isArray(body.professionals) ? body.professionals.filter(Number.isInteger) : [];
    await sql.begin(async tx => {
      const [saved] = body.id
        ? await tx`update services set ${tx(row)} where id = ${whole(body.id, 'el servicio', 1, 1e9)} returning id`
        : await tx`insert into services ${tx({ ...row, sort: 1000 })} returning id`;
      if (!saved) throw new Refusal(404, 'No encontramos ese servicio.');
      await tx`delete from service_professionals where service_id = ${saved.id}`;
      for (const id of people) await tx`insert into service_professionals values (${saved.id}, ${id})`;
    });
  }),
  'POST profesional': signedIn(async (sql, _context, body) => {
    const name = text(body.name, 'el nombre', 60, true), active = body.active !== false;
    let hours: Record<string, number[]> | null = null;
    if (body.hours) {
      hours = {};
      for (const day of '0123456') {
        if (!body.hours[day]) continue;
        const open = whole(body.hours[day][0], 'el horario', 0, 1439), close = whole(body.hours[day][1], 'el horario', open + 1, 1440);
        hours[day] = [open, close];
      }
    }
    const value = hours && sql.json(hours);
    if (body.id) await sql`update professionals set name = ${name}, active = ${active}, hours = ${value} where id = ${whole(body.id, 'el profesional', 1, 1e9)}`;
    else await sql`insert into professionals (name, active, hours, sort) values (${name}, ${active}, ${value}, 1000)`;
  }),
  'POST online': signedIn(async (sql, _context, body) => {
    await sql`update settings set value = ${sql.json(body.online === true)} where key = 'online'`;
  }),
};
export const ALL: APIRoute = context => dispatch(context, handlers);
