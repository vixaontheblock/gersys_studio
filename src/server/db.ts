import postgres from 'postgres';
import { schema, seed } from './schema';

let sql: postgres.Sql | undefined;
let prepared: Promise<unknown> | undefined;

/** The database, with its tables created on first use. Null while no database is connected. */
export async function database() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) return null;
  // Neon's pooled address shares connections between requests, which rules out prepared statements.
  sql ??= postgres(url, { max: 3, idle_timeout: 20, connect_timeout: 10, prepare: false, onnotice: () => {} });
  prepared ??= prepare(sql).catch(error => { prepared = undefined; throw error; });
  await prepared;
  return sql;
}
export type Sql = NonNullable<Awaited<ReturnType<typeof database>>>;

async function prepare(db: postgres.Sql) {
  const [{ done }] = await db`select to_regclass('public.settings') is not null as done`;
  if (done) return;
  await db.begin(async tx => {
    await tx`select pg_advisory_xact_lock(351688)`;
    const [{ done }] = await tx`select to_regclass('public.settings') is not null as done`;
    if (done) return;
    await tx.unsafe(schema);
    await seed(tx);
  });
}
