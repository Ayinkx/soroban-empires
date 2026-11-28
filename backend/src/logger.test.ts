import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { log, getCorrelationId } from './logger';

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
