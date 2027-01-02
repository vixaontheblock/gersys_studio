import type postgres from 'postgres';

export const schema = `
create extension if not exists btree_gist;
create table professionals (
  id serial primary key, name text not null, active boolean not null default true,
  sort int not null default 0, hours jsonb
);
create table services (
  id serial primary key, category text not null, name text not null, note text not null default '',
  minutes int check (minutes between 5 and 720), price_cents int check (price_cents >= 0),
  active boolean not null default true, sort int not null default 0
);
create table service_professionals (
  service_id int not null references services on delete cascade,
  professional_id int not null references professionals on delete cascade,
  primary key (service_id, professional_id)
);
create table appointments (
  id uuid primary key default gen_random_uuid(),
  professional_id int not null references professionals,
  kind text not null default 'booking' check (kind in ('booking', 'block')),
  status text not null default 'booked' check (status in ('booked', 'done', 'no_show', 'cancelled')),
  source text not null default 'salon' check (source in ('web', 'salon')),
  items jsonb not null default '[]',
  client_name text not null default '', client_phone text not null default '', note text not null default '',
  starts_at timestamptz not null, ends_at timestamptz not null check (ends_at > starts_at),
  created_at timestamptz not null default now(),
  -- The database itself refuses two appointments at once with the same person.
  constraint no_double_booking exclude using gist
    (professional_id with =, tstzrange(starts_at, ends_at) with &&) where (status <> 'cancelled')
);
create index on appointments (starts_at);
create index on appointments (client_phone);
create table sessions (token_hash text primary key, expires_at timestamptz not null);
create table attempts (key text not null, at timestamptz not null default now());
create index on attempts (key, at);
create table settings (key text primary key, value jsonb not null);
insert into settings values ('online', 'false');
`;

// Team, services, prices and durations as AgendaPro showed them on 1 January 2027.
// Services without minutes need a conversation first: the website sends them to WhatsApp.
const team = ['Gersys Moreta', 'Gladys Pontier', 'Martha González', 'Erica Diaz', 'Maria Isabel Hernandez'];
const [gersys, gladys, martha, erica, maria] = team;
const everyone = team;
const catalog: [category: string, name: string, minutes: number | null, dollars: number | null, people: string[], note?: string][] = [
  ['Alisados', 'Botox capilar', 180, null, [gladys, martha]],
  ['Alisados', 'Discipline Alfaparf', 180, null, [gladys, martha]],
  ['Alisados', 'Keratina', 180, null, [gladys, martha], 'El precio es con evaluación previa.'],
  ['Colorimetría', 'Contorno', 120, null, [gersys]],
  ['Colorimetría', 'Coronilla', 180, null, [gersys]],
  ['Colorimetría', 'Prueba de mechón', 40, 25, [gersys, maria]],
  ['Peinado', 'Blower + plancha', 60, 22, everyone],
  ['Peinado', 'Ondas', 20, 15, everyone],
  ['Tinte', 'Tinte de raíz', 60, 60, [gersys, gladys, martha]],
  ['Tratamientos', 'Fusio-Dose Kérastase', 10, 45, [erica, gladys, maria]],
  ['Tratamientos', 'Terapia capilar', 20, 55, [erica, gladys, maria], '2 sesiones.'],
  ['Tratamientos', 'Tratamiento de hidratación', 60, null, everyone],
  ['Tratamientos', 'Tratamiento Kérastase', 10, 50, [erica, gladys, maria]],
  ['Con consulta previa', 'Balayage', null, null, []],
  ['Con consulta previa', 'Color y mechas', null, null, []],
  ['Con consulta previa', 'Corte y secado', null, null, []],
  ['Con consulta previa', 'Manicure y pedicure', null, null, []],
  ['Con consulta previa', 'Maquillaje, cejas y pestañas', null, null, []],
];

export async function seed(tx: postgres.TransactionSql) {
  const ids = new Map<string, number>();
  for (const [sort, name] of team.entries()) {
    const [row] = await tx`insert into professionals (name, sort) values (${name}, ${sort}) returning id`;
    ids.set(name, row.id);
  }
  for (const [sort, [category, name, minutes, dollars, people, note = '']] of catalog.entries()) {
    const [row] = await tx`insert into services (category, name, minutes, price_cents, note, sort)
      values (${category}, ${name}, ${minutes}, ${dollars === null ? null : dollars * 100}, ${note}, ${sort}) returning id`;
    for (const person of people) await tx`insert into service_professionals values (${row.id}, ${ids.get(person)!})`;
  }
}
