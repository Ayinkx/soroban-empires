import { test, expect, type Page } from '@playwright/test';
import { installFreighterStub } from './support/freighter-stub';

const BACKEND_URL = 'http://localhost:3000';

/** A real (checksum-valid) Stellar address for the simulated Freighter account. */
const PLAYER_ADDRESS = 'GC3BJ52UL6CBAJBSZRX5DIPHXUW6OGJFVWMQKV3GLBMXHEZ66BWLXZN6';

/** Galaxy systems for testing. */
const GALAXY_ROWS = [
  {
    system_id: 1,
    owner: PLAYER_ADDRESS,
    coord_x: 0,
    coord_y: 0,
    resource_type: 'Iron',
    resource_yield: 50,
    defense_rating: 5,
    last_claimed: '0',
  },
  {
    system_id: 2,
    owner: null,
    coord_x: 1,
    coord_y: 0,
    resource_type: 'Energy',
    resource_yield: 30,
    defense_rating: 3,
    last_claimed: '0',
  },
];

/** Player resource balances. After trustline setup, these should update. */
const PLAYER_BALANCES = {
  Iron: '100',
  Energy: '50',
  Plasma: '25',
};

/** Player fleet data. */
const PLAYER_FLEET = {
  scouts: 5,
  fighters: 2,
  cruisers: 1,
  dreadnoughts: 0,
  location: 1,
  last_moved: 0,
};

/**
 * Mocks backend API responses with CORS headers for cross-origin requests.
 */
async function mockBackend(page: Page): Promise<void> {
  const cors = { 'Access-Control-Allow-Origin': '*' };

  // Catch-all 404 for unmocked routes
  await page.route(`${BACKEND_URL}/**`, (route) =>
    route.fulfill({
      status: 404,
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'not mocked in this test' }),
    }),
  );

  // Galaxy data
  await page.route(`${BACKEND_URL}/galaxy`, (route) =>
    route.fulfill({
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify({ systems: GALAXY_ROWS, pagination: null }),
    }),
  );

  // Player balances
  await page.route(`${BACKEND_URL}/player/${PLAYER_ADDRESS}/balances`, (route) =>
    route.fulfill({
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify(PLAYER_BALANCES),
    }),
  );

  // Player fleet
  await page.route(`${BACKEND_URL}/player/${PLAYER_ADDRESS}/fleet`, (route) =>
    route.fulfill({
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify(PLAYER_FLEET),
    }),
  );

  // Player profile
  await page.route(`${BACKEND_URL}/player/${PLAYER_ADDRESS}`, (route) =>
    route.fulfill({
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify({
        address: PLAYER_ADDRESS,
        systems_owned: 1,
        total_fleet_power: 100,
      }),
    }),
  );

  // Recently active players (empty list is fine)
  await page.route(`${BACKEND_URL}/players/recently-active`, (route) =>
    route.fulfill({
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify({ players: [], pagination: null }),
    }),
  );

  // Leaderboard (empty list is fine)
  await page.route(`${BACKEND_URL}/leaderboard`, (route) =>
    route.fulfill({
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify({ players: [], pagination: null }),
    }),
  );

  // Recent battles (empty list is fine)
  await page.route(`${BACKEND_URL}/battles/recent`, (route) =>
    route.fulfill({
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify({ battles: [], pagination: null }),
    }),
  );
}

/**
 * Answers the Soroban RPC `getLedgerEntries` call used to check for trustlines.
 * An empty entry list means every resource trustline is still missing.
 */
async function mockSorobanRpc(page: Page): Promise<void> {
  await page.route('https://soroban-testnet.stellar.org/**', (route) => {
    const body = route.request().postDataJSON() as { id?: number; method?: string } | null;
    if (body?.method !== 'getLedgerEntries') return route.abort();
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: body.id ?? 1,
        result: { entries: [], latestLedger: 1000 },
      }),
    });
  });
}

test.describe('resource mining -> trustline setup -> balance display flow', () => {
  test('shows the resource setup banner when trustlines are missing', async ({ page }) => {
    // Skip onboarding modal that covers the Connect button
    await page.addInitScript(() => {
      window.localStorage.setItem('soroban-empires:onboarding-dismissed', 'true');
    });

    // Install Freighter stub with signing support
    await page.addInitScript(installFreighterStub, PLAYER_ADDRESS);

    // Block live network calls (Horizon, Soroban RPC) — only mocked backend is allowed
    await page.route('https://**', (route) => route.abort());
    await mockSorobanRpc(page);

    // Mock the backend API
    await mockBackend(page);

    // Load the app
    await page.goto('/');

    // Step 1: Connect wallet
    await page.getByRole('button', { name: 'Connect Freighter' }).click();

    // Verify wallet is connected
    await expect(
      page.getByRole('button', { name: `Connected wallet: ${PLAYER_ADDRESS}` }),
    ).toBeVisible();

    // Step 2: The banner lists every resource trustline the wallet is missing.
    const setupBanner = page.locator("text=/can't hold.*yet/i");
    await expect(setupBanner).toBeVisible({ timeout: 5000 });
    await expect(setupBanner).toContainText('IRON');
    await expect(setupBanner).toContainText('NRGY');
    await expect(setupBanner).toContainText('PLSM');

    // Step 3: The banner offers the one-click setup.
    await expect(page.getByRole('button', { name: /set up resources/i })).toBeVisible();

    // Step 4: The galaxy map is still visible and interactive.
    await expect(page.getByRole('img', { name: 'Galaxy map' })).toBeVisible();
    await expect(page.getByTestId('galaxy-cell-1')).toBeVisible();
  });

  test('hides the resource setup banner when the trustline check fails', async ({ page }) => {
    // A failed RPC check must not block the game or show a misleading banner.
    await page.addInitScript(() => {
      window.localStorage.setItem('soroban-empires:onboarding-dismissed', 'true');
    });

    await page.addInitScript(installFreighterStub, PLAYER_ADDRESS);
    await page.route('https://**', (route) => route.abort());
    await mockBackend(page);

    await page.goto('/');
    await page.getByRole('button', { name: 'Connect Freighter' }).click();

    await expect(page.getByRole('img', { name: 'Galaxy map' })).toBeVisible();
    await expect(page.getByRole('button', { name: /set up resources/i })).toHaveCount(0);
  });
});
