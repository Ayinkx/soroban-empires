import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      thresholds: { statements: 97, branches: 93, functions: 99, lines: 97 },
    },
  },
});
