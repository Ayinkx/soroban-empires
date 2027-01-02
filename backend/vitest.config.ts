import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      thresholds: { statements: 90, branches: 85, functions: 91, lines: 90 },
    },
  },
});
