import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { errorText, log, getCorrelationId } from './logger';

function spyOnStdoutWrite() {
  return vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
}

let writeSpy: ReturnType<typeof spyOnStdoutWrite>;

beforeEach(() => {
  writeSpy = spyOnStdoutWrite();
});

afterEach(() => {
  writeSpy.mockRestore();
});

function lastLog(): Record<string, unknown> {
  const call = writeSpy.mock.calls.at(-1);
  return JSON.parse(String(call?.[0]));
}

describe('logger', () => {
  it('logs structured JSON with level and message', () => {
    log('info', 'test message');
    expect(writeSpy).toHaveBeenCalledTimes(1);
    const parsed = lastLog();
    expect(parsed.level).toBe('info');
    expect(parsed.message).toBe('test message');
    expect(parsed.timestamp).toBeDefined();
  });

  it('includes extra fields in the log output', () => {
    log('warn', 'slow query', { duration: 500, table: 'fleets' });
    const parsed = lastLog();
    expect(parsed.level).toBe('warn');
    expect(parsed.message).toBe('slow query');
    expect(parsed.duration).toBe(500);
    expect(parsed.table).toBe('fleets');
  });

  it('logs at error level', () => {
    log('error', 'something broke', { code: 'E_X' });
    const parsed = lastLog();
    expect(parsed.level).toBe('error');
    expect(parsed.code).toBe('E_X');
  });

  it('returns undefined correlation ID outside a request context', () => {
    expect(getCorrelationId()).toBeUndefined();
  });
});

describe('errorText', () => {
  it('shows the message of an error and the contents of a plain object', () => {
    expect(errorText(new Error('rpc down'))).toBe('Error: rpc down');
    expect(errorText({ code: -32600, message: 'bad ledger' })).toBe(
      '{"code":-32600,"message":"bad ledger"}',
    );
  });
});
