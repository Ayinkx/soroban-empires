import { defineConfig, devices } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PORT = 5173;

/** Maps the repo's testnet deployment file to the VITE_ vars the app needs at runtime. */
function testnetEnv(): Record<string, string> {
  const raw = readFileSync(resolve(__dirname, '../.env.testnet'), 'utf8');
  const vars: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const match = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (match) vars[match[1]] = match[2];
  }
  return {
    VITE_SOROBAN_RPC_URL: vars.SOROBAN_RPC_URL,
    VITE_NETWORK_PASSPHRASE: vars.STELLAR_NETWORK_PASSPHRASE,
    VITE_CONTRACT_GALAXY_MAP: vars.CONTRACT_GALAXY_MAP,
    VITE_CONTRACT_RESOURCES: vars.CONTRACT_RESOURCES,
    VITE_CONTRACT_FLEET: vars.CONTRACT_FLEET,
    VITE_CONTRACT_BATTLE: vars.CONTRACT_BATTLE,
    VITE_RESOURCE_ISSUER: vars.RESOURCE_ISSUER,
  };
}

/** Drives the real app in headless Chromium. Backend and Freighter are mocked; see CONTRIBUTING.md (#128). */
export default defineConfig({
  testDir: './e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `pnpm exec vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    env: testnetEnv(),
  },
});
