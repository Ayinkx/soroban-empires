import { describe, it, expect, vi, afterEach } from 'vitest';
import { createPool, isRejectedData } from './pool';
import { log } from '../logger';

vi.mock('../logger', () => ({ log: vi.fn() }));

afterEach(() => vi.clearAllMocks());

describe('createPool', () => {
  it('logs an idle connection error instead of throwing it', async () => {
    const pool = createPool('postgres://localhost/unused');

    // An EventEmitter throws an 'error' event that nobody listens to.
    expect(() => pool.emit('error', new Error('connection reset'), {} as never)).not.toThrow();

    expect(log).toHaveBeenCalledWith('error', 'Idle database connection failed', {
      error: 'Error: connection reset',
    });
    await pool.end();
  });
});

describe('isRejectedData', () => {
  const withCode = (code: string) => Object.assign(new Error('failed'), { code });

  it.each(['22001', '22021', '22P05', '23503', '23505'])('is true for SQLSTATE %s', (code) => {
    expect(isRejectedData(withCode(code))).toBe(true);
  });

  it.each([
    ['a lost connection', withCode('ECONNRESET')],
    ['a server that shuts down', withCode('57P01')],
    ['a full disk', withCode('53100')],
    ['a deadlock', withCode('40P01')],
    ['a missing table', withCode('42P01')],
    ['an error without a code', new Error('Connection terminated unexpectedly')],
    ['nothing', undefined],
  ])('is false for %s', (_case, err) => {
    expect(isRejectedData(err)).toBe(false);
  });
});
