import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
const template = readFileSync(join(root, '.github/PULL_REQUEST_TEMPLATE.md'), 'utf8');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

test('changelog records a dated version with a comparison link', () => {
  const escapedVersion = version.replaceAll('.', '\\.');
  assert.match(changelog, new RegExp(`## \\[${escapedVersion}\\] - \\d{4}-\\d{2}-\\d{2}`));
  assert.match(changelog, new RegExp(`\\[${escapedVersion}\\]: https://github\\.com/Ayinkx/soroban-empires/compare/\\S+\\.\\.\\.\\S+`));
});

test('changelog does not claim nonexistent testnet CI and PRs check it', () => {
  assert.doesNotMatch(changelog, /testnet CI workflow/i);
  assert.match(template, /- \[ \].*changelog/i);
});
