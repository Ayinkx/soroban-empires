import { describe, it, expect, vi, afterEach } from 'vitest';
import { createPool } from './pool';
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
