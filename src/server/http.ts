import { createHash } from 'node:crypto';
import type { APIContext } from 'astro';
import { database, type Sql } from './db';

/** An answer for the person, as opposed to a fault of ours. */
export class Refusal extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });

export type Handler = (sql: Sql, context: APIContext, body: Record<string, any>) => Promise<unknown>;

/** Runs `METHOD action` from the map and turns whatever happens into JSON. */
export async function dispatch(context: APIContext, handlers: Record<string, Handler>) {
  const handler = handlers[`${context.request.method} ${context.params.accion}`];
  if (!handler) return json({ error: 'No encontrado.' }, 404);
  try {
    const sql = await database();
    if (!sql) return json({ error: 'La agenda no está conectada.' }, 503);
    let body = {};
    if (context.request.method !== 'GET') {
      // Requiring JSON also keeps other sites from posting here with a plain form.
      if (!context.request.headers.get('content-type')?.startsWith('application/json')) throw new Refusal(415, 'Formato no válido.');
      body = await context.request.json().catch(() => null);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Refusal(400, 'Datos no válidos.');
    }
    return json(await handler(sql, context, body) ?? { ok: true });
  } catch (error: any) {
    if (error instanceof Refusal) return json({ error: error.message }, error.status);
    if (error?.constraint_name === 'no_double_booking') return json({ error: 'Esa hora ya está ocupada. Elige otra.' }, 409);
    console.error(error);
    return json({ error: 'Algo falló de nuestro lado. Inténtalo de nuevo.' }, 500);
  }
}

export const hash = (value: string) => createHash('sha256').update(value).digest('hex');

/** Counts one attempt and refuses when there were already `max` in the last `minutes`. */
export async function limit(sql: Sql, key: string, max: number, minutes: number) {
  await sql`delete from attempts where at < now() - interval '1 day'`;
  const [{ count }] = await sql`select count(*)::int as count from attempts where key = ${key} and at > now() - ${minutes} * interval '1 minute'`;
  if (count >= max) throw new Refusal(429, 'Demasiados intentos. Espera unos minutos.');
  await sql`insert into attempts (key) values (${key})`;
}

export function text(value: unknown, label: string, max: number, required = false) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (required && !clean) throw new Refusal(400, `Falta ${label}.`);
  if (clean.length > max) throw new Refusal(400, `${label[0].toUpperCase() + label.slice(1)} es demasiado largo.`);
  return clean;
}
/** Digits only, with Panama's country code when the person leaves it out. */
export function phone(value: unknown, required: boolean) {
  const digits = typeof value === 'string' ? value.replace(/\D/g, '') : '';
  if (!digits && !required) return '';
  if (digits.length < 7 || digits.length > 15) throw new Refusal(400, 'Escribe un teléfono válido.');
  return digits.length <= 8 ? `507${digits}` : digits;
}
export function whole(value: unknown, label: string, min: number, max: number) {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) throw new Refusal(400, `Revisa ${label}.`);
  return value as number;
}
export function uuid(value: unknown) {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/.test(value)) throw new Refusal(404, 'No encontramos esa cita.');
  return value;
}
