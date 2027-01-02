import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

for (const [pkg, excluded] of [
  ['sdk', 'src/client.write.test.ts'],
  ['backend', 'src/indexer/processor.test.ts'],
  ['frontend', 'src/components/GameView.test.tsx'],
]) {
  test(`${pkg} rejects a coverage drop`, () => {
    const result = spawnSync(
      'pnpm',
      ['exec', 'vitest', 'run', '--coverage', '--exclude', excluded],
      {
        cwd: fileURLToPath(new URL(`../${pkg}/`, import.meta.url)),
        encoding: 'utf8',
        maxBuffer: 20 * 1024 * 1024,
      },
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stdout + result.stderr, /coverage.*threshold/i);
  });
}
