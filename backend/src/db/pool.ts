import { Pool } from 'pg';
import { log } from '../logger';

/**
 * Creates the database pool. An idle connection can fail at any time, such as
 * when Postgres restarts; without a listener that error would end the process.
 */
export function createPool(connectionString: string): Pool {
  const pool = new Pool({ connectionString });
  pool.on('error', (err) =>
    log('error', 'Idle database connection failed', { error: String(err) }),
  );
  return pool;
}

/**
 * Whether Postgres refused the values themselves: SQLSTATE class 22 (data
 * exception) or 23 (constraint violation). Sending them again cannot help,
 * unlike after a lost connection or a full disk.
 */
export function isRejectedData(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^2[23][0-9A-Z]{3}$/.test(code);
}

/** Runs `work` in one transaction: either everything it writes is kept, or nothing is. */
export async function inTransaction<T>(db: Pool, work: (db: Pool) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // The queries only call query(), which a client has too.
    const result = await work(client as unknown as Pool);
    await client.query('COMMIT');
    client.release();
    return result;
  } catch (err) {
    await client.query('ROLLBACK').then(
      () => client.release(),
      // The connection is broken, so the pool must not hand it out again.
      () => client.release(true),
    );
    throw err;
  }
}
