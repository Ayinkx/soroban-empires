import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { loadEnv } from './env';

const folder = mkdtempSync(join(tmpdir(), 'soroban-empires-env-'));

afterEach(() => {
  vi.unstubAllEnvs();
  delete process.env.ENV_TEST_NEW;
  rmSync(folder, { recursive: true, force: true });
});

describe('loadEnv', () => {
  it('loads new variables, keeps the ones already set, and ignores a missing file', () => {
    vi.stubEnv('ENV_TEST_SET', 'from the host');
    const file = join(folder, '.env');
    writeFileSync(file, 'ENV_TEST_NEW=from the file\nENV_TEST_SET=from the file\n');

    loadEnv(file);

    expect(process.env.ENV_TEST_NEW).toBe('from the file');
    expect(process.env.ENV_TEST_SET).toBe('from the host');
    expect(() => loadEnv(join(folder, 'missing.env'))).not.toThrow();
  });
});
