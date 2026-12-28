import { join } from 'path';
import { PGlite, types } from '@electric-sql/pglite';
import { runner } from 'node-pg-migrate';
import { Pool } from 'pg';

const MIGRATIONS_DIR = join(__dirname, '..', '..', 'migrations');

const asText = (value: string) => value;

/**
 * Creates an empty in-memory Postgres with every migration applied. It runs the
 * real SQL inside the test process, so it needs neither Docker nor a server.
 */
export async function createTestDb(): Promise<Pool> {
  const postgres = await PGlite.create({
    // node-postgres returns these as text too.
    parsers: { [types.INT8]: asText, [types.NUMERIC]: asText },
  });

  const query = async (text: string, values: unknown[] = []) => {
    // Only exec() accepts several statements at once, which migrations use.
    if (values.length > 0) return postgres.query(text, values);
    const results = await postgres.exec(text);
    return results[results.length - 1] ?? { rows: [] };
  };

  await runner({
    dbClient: { query } as never,
    dir: MIGRATIONS_DIR,
    direction: 'up',
    migrationsTable: 'pgmigrations',
    count: Infinity,
    noLock: true,
    log: () => {},
  });

  // There is one connection, so a client from the pool is the database itself.
  const connect = async () => ({ query, release: () => {} });
  return { query, connect, end: () => postgres.close() } as unknown as Pool;
}
