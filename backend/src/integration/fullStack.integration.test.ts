/**
 * Full-stack integration test (#309): mock Soroban RPC -> real indexer ->
 * real processor -> real Postgres -> real API routes.
 *
 * Nothing in the chain under test is mocked. The only test doubles are at the
 * edges: a tiny HTTP server that speaks Soroban's JSON-RPC `getEvents`, and the
 * Postgres container from the repo's docker-compose.yml.
 *
 * Database selection, in order:
 *   1. INTEGRATION_DATABASE_URL — an existing Postgres to use (e.g. a CI service
 *      container). A throwaway database is created on it and dropped afterwards.
 *   2. Otherwise, if Docker is available, `docker compose up postgres` is run
 *      under a separate project name on INTEGRATION_POSTGRES_PORT (default
 *      55432) and torn down with its volume afterwards.
 *   3. Otherwise an in-memory Postgres inside the test process (PGlite).
 *
 * Set SKIP_INTEGRATION_TESTS=1 to skip it explicitly.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync, spawnSync } from 'child_process';
import { createServer, Server } from 'http';
import { AddressInfo } from 'net';
import { join } from 'path';
import express from 'express';
import request from 'supertest';
import { Pool } from 'pg';
import { runner } from 'node-pg-migrate';
import { Address, Keypair, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { startIndexer } from '../indexer/indexer';
import { EventListenerHandle } from '../indexer/eventListener';
import { createGalaxyRouter } from '../api/routes/galaxy';
import { createPlayerRouter } from '../api/routes/player';
import { createLeaderboardRouter } from '../api/routes/leaderboard';
import { errorHandler } from '../api/middleware/errorHandler';
import { galaxyInstanceEntry, starSystemEntry, TEST_GALAXY_MAP } from '../testing/ledgerEntries';
import { createTestDb } from '../testing/testDb';

// ── Environment detection ─────────────────────────────────────────────────────

const REPO_ROOT = join(__dirname, '..', '..', '..');
const MIGRATIONS_DIR = join(__dirname, '..', '..', 'migrations');
const COMPOSE_FILE = join(REPO_ROOT, 'docker-compose.yml');
const COMPOSE_PROJECT = 'soroban-empires-integration-test';
const COMPOSE_PORT = process.env.INTEGRATION_POSTGRES_PORT ?? '55432';

function dockerIsAvailable(): boolean {
  const result = spawnSync('docker', ['compose', 'version'], { stdio: 'ignore' });
  if (result.status !== 0) return false;
  return spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
}

const explicitDatabaseUrl = process.env.INTEGRATION_DATABASE_URL;
const isSkipped = Boolean(process.env.SKIP_INTEGRATION_TESTS);
const usesServer = !isSkipped && (Boolean(explicitDatabaseUrl) || dockerIsAvailable());

// ── Postgres lifecycle ────────────────────────────────────────────────────────

function compose(args: string[]): void {
  execFileSync('docker', ['compose', '-f', COMPOSE_FILE, '-p', COMPOSE_PROJECT, ...args], {
    env: { ...process.env, POSTGRES_PORT: COMPOSE_PORT },
    stdio: 'pipe',
  });
}

/** Starts (or reuses) a Postgres server and returns a URL with admin rights. */
function startPostgres(): string {
  if (explicitDatabaseUrl) return explicitDatabaseUrl;
  // --wait blocks until the compose healthcheck (pg_isready) passes.
  compose(['up', '-d', '--wait', 'postgres']);
  return `postgres://postgres:postgres@127.0.0.1:${COMPOSE_PORT}/soroban-empires`;
}

function stopPostgres(): void {
  if (explicitDatabaseUrl || !usesServer) return;
  compose(['down', '-v']);
}

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

// ── Mock Soroban RPC ──────────────────────────────────────────────────────────

interface JsonRpcCall {
  id: number;
  method: string;
  params: {
    startLedger?: number;
    pagination?: { cursor?: string };
    filters?: unknown[];
    keys?: string[];
  };
}

type RawEvent = ReturnType<typeof claimedEvent>;

interface MockRpc {
  url: string;
  requests: JsonRpcCall[];
  /** Moves the chain one ledger on, as happens every few seconds on the network. */
  closeLedger: () => void;
  close: () => Promise<void>;
}

/**
 * Minimal JSON-RPC server that answers the way Soroban RPC does: `getHealth`,
 * `getLedgerEntries` from `ledger`, and `getEvents` at or after `startLedger`.
 */
async function startMockRpc(
  events: RawEvent[],
  ledger: xdr.LedgerEntryData[],
  firstLatestLedger: number,
): Promise<MockRpc> {
  let latestLedger = firstLatestLedger;
  const requests: JsonRpcCall[] = [];
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const call = JSON.parse(body) as JsonRpcCall;
      requests.push(call);
      res.setHeader('Content-Type', 'application/json');
      const reply = (content: object) =>
        res.end(JSON.stringify({ jsonrpc: '2.0', id: call.id, ...content }));

      if (call.method === 'getHealth') {
        const result = { status: 'healthy', latestLedger, oldestLedger: OLDEST_LEDGER };
        reply({ result: { ...result, ledgerRetentionWindow: latestLedger - OLDEST_LEDGER } });
        return;
      }
      if (call.method === 'getLedgerEntries') {
        const entries = ledger
          .map((data) => ({ key: ledgerKeyOf(data), xdr: data.toXDR('base64') }))
          .filter(({ key }) => call.params.keys?.includes(key))
          .map((entry) => ({ ...entry, lastModifiedLedgerSeq: latestLedger }));
        reply({ result: { entries, latestLedger } });
        return;
      }
      if (call.method !== 'getEvents') {
        reply({ error: { code: -32601, message: 'not mocked' } });
        return;
      }

      const { startLedger } = call.params;
      const isNextPage = typeof call.params.pagination?.cursor === 'string';
      // The real node refuses a start ledger that is missing or no longer kept.
      if (!isNextPage && !startLedger) {
        reply({ error: { code: -32602, message: 'startLedger must be positive' } });
        return;
      }
      if (!isNextPage && (startLedger! < OLDEST_LEDGER || startLedger! > latestLedger)) {
        reply({ error: { code: -32600, message: 'startLedger must be within the ledger range' } });
        return;
      }
      // The mock has a single page. The next one is empty and repeats the cursor,
      // which is how the real node ends pagination.
      const matching = isNextPage ? [] : events.filter((e) => e.ledger >= startLedger!);
      const result: Record<string, unknown> = {
        events: matching,
        latestLedger,
        oldestLedger: OLDEST_LEDGER,
        latestLedgerCloseTime: '1763640000',
        oldestLedgerCloseTime: '1763600000',
      };
      result.cursor = call.params.pagination?.cursor ?? `${latestLedger}-0`;
      reply({ result });
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    closeLedger: () => {
      latestLedger += 1;
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/** The oldest ledger the mock node still has. */
const OLDEST_LEDGER = 1_000;

/** The key a node would list this ledger entry under. */
function ledgerKeyOf(data: xdr.LedgerEntryData): string {
  const { contract, key, durability } = (data as { contractData: xdr.ContractDataEntry })
    .contractData;
  const ledgerKey = new xdr.LedgerKeyContractData({ contract, key, durability });
  return xdr.LedgerKey.contractData(ledgerKey).toXDR('base64');
}

/** Encodes a galaxy-map `claimed` event exactly as the contract publishes it. */
function claimedEvent(contractId: string, player: string, systemId: number, ledger: number) {
  return {
    type: 'contract',
    ledger,
    ledgerClosedAt: '2026-11-20T12:00:00Z',
    contractId,
    id: `${ledger}-0000000001-0000000001`,
    operationIndex: 0,
    transactionIndex: 0,
    txHash: '0'.repeat(64),
    inSuccessfulContractCall: true,
    // (symbol_short!("claimed"), player), system_id
    topic: [
      nativeToScVal('claimed', { type: 'symbol' }).toXDR('base64'),
      new Address(player).toScVal().toXDR('base64'),
    ],
    value: nativeToScVal(systemId, { type: 'u32' }).toXDR('base64'),
  };
}

// ── API under test ────────────────────────────────────────────────────────────

/** The same router composition as src/index.ts, minus listen/env side effects. */
function buildApi(db: Pool) {
  const app = express();
  app.use(express.json());
  app.use('/galaxy', createGalaxyRouter(db));
  app.use('/player', createPlayerRouter(db));
  app.use('/leaderboard', createLeaderboardRouter(db));
  app.use(errorHandler);
  return app;
}

async function waitFor<T>(probe: () => Promise<T | undefined>, timeoutMs = 10_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`condition not met within ${timeoutMs}ms`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

// ── Test ──────────────────────────────────────────────────────────────────────

describe.skipIf(isSkipped)(
  'full stack: mock RPC -> indexer -> processor -> Postgres -> API (#309)',
  () => {
    const GALAXY_CONTRACT = TEST_GALAXY_MAP;
    const GRID_SIZE = 3;
    const PLAYER = Keypair.random().publicKey();
    const SYSTEM_ID = 7;
    const EVENT_LEDGER = 1_200;
    const LATEST_LEDGER = 1_234;
    const testDatabase = `soroban-empires_it_${process.pid}_${Date.now()}`;

    let adminPool: Pool | undefined;
    let db: Pool;
    let rpc: MockRpc;
    let indexer: EventListenerHandle | undefined;

    /** Creates a migrated throwaway database on the Postgres server. */
    async function createServerDb(): Promise<Pool> {
      const adminUrl = startPostgres();
      adminPool = new Pool({ connectionString: adminUrl });
      await adminPool.query(`CREATE DATABASE "${testDatabase}"`);

      const databaseUrl = withDatabase(adminUrl, testDatabase);
      await runner({
        databaseUrl,
        dir: MIGRATIONS_DIR,
        direction: 'up',
        migrationsTable: 'pgmigrations',
        count: Infinity,
        log: () => {},
      });
      return new Pool({ connectionString: databaseUrl });
    }

    beforeAll(async () => {
      db = usesServer ? await createServerDb() : await createTestDb();

      const systems = Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, id) =>
        starSystemEntry(GALAXY_CONTRACT, id, { owner: id === SYSTEM_ID ? PLAYER : null }),
      );
      rpc = await startMockRpc(
        [claimedEvent(GALAXY_CONTRACT, PLAYER, SYSTEM_ID, EVENT_LEDGER)],
        [galaxyInstanceEntry(GALAXY_CONTRACT, GRID_SIZE), ...systems],
        LATEST_LEDGER,
      );
    }, 180_000);

    afterAll(async () => {
      indexer?.stop();
      await rpc?.close();
      await db?.end();
      if (adminPool) {
        await adminPool
          .query(`DROP DATABASE IF EXISTS "${testDatabase}" WITH (FORCE)`)
          .catch(() => {});
        await adminPool.end();
      }
      stopPostgres();
    }, 60_000);

    it('a claimed event fed through the real indexer is served by the API', async () => {
      const api = buildApi(db);
      const indexerErrors: unknown[] = [];

      // Before indexing, the API knows nothing about the player.
      expect((await request(api).get(`/player/${PLAYER}`)).status).toBe(404);

      indexer = await startIndexer({
        db,
        rpcUrl: rpc.url,
        allowHttp: true,
        contractIds: [GALAXY_CONTRACT],
        galaxyMapId: GALAXY_CONTRACT,
        // Comfortably longer than one mock round-trip so poll cycles never
        // overlap (startEventListener does not guard against that itself).
        pollIntervalMs: 250,
        onError: (err) => indexerErrors.push(err),
      });

      // One poll cycle has run (a page plus its cursor follow-up). Surface any
      // indexer failure as itself instead of waiting for a bare timeout.
      const eventCalls = () => rpc.requests.filter((r) => r.method === 'getEvents');
      await waitFor(async () => (eventCalls().length >= 2 ? true : undefined));
      expect(indexerErrors).toEqual([]);

      // The empty database now holds the whole grid, read from the contract.
      const grid = await waitFor(async () => {
        const { rows } = await db.query('SELECT COUNT(*) AS total FROM star_systems');
        return Number(rows[0].total) > 0 ? Number(rows[0].total) : undefined;
      });
      expect(grid).toBe(GRID_SIZE * GRID_SIZE);

      const player = await waitFor(async () => {
        const res = await request(api).get(`/player/${PLAYER}`);
        return res.status === 200 ? res.body.player : undefined;
      });
      expect(player).toMatchObject({ address: PLAYER, systems_owned: 1 });

      const system = await request(api).get(`/galaxy/${SYSTEM_ID}`);
      expect(system.status).toBe(200);
      expect(system.body).toMatchObject({
        system: expect.objectContaining({
          system_id: SYSTEM_ID,
          owner: PLAYER,
          resource_yield: 17,
        }),
      });

      const leaderboard = await request(api).get('/leaderboard');
      expect(leaderboard.body.players.map((p: { address: string }) => p.address)).toContain(PLAYER);

      // The indexer asked the RPC for this contract's events, starting from the
      // fresh database's cursor, and persisted where to resume.
      const [firstCall] = eventCalls();
      expect(firstCall.params.filters).toEqual([
        { type: 'contract', contractIds: [GALAXY_CONTRACT] },
      ]);
      expect(firstCall.params.startLedger).toBeGreaterThanOrEqual(OLDEST_LEDGER);

      const cursor = await waitFor(async () => {
        const { rows } = await db.query('SELECT last_ledger FROM indexer_state WHERE id = 1');
        return Number(rows[0]?.last_ledger) === LATEST_LEDGER + 1 ? rows[0].last_ledger : undefined;
      });
      expect(Number(cursor)).toBe(LATEST_LEDGER + 1);

      // Later polls resume past the event, so it is not applied twice.
      rpc.closeLedger();
      await waitFor(async () => (eventCalls().length >= 3 ? true : undefined));
      expect(eventCalls()[2].params.startLedger).toBe(LATEST_LEDGER + 1);
      const again = await request(api).get(`/player/${PLAYER}`);
      expect(again.body.player.systems_owned).toBe(1);

      expect(indexerErrors).toEqual([]);
    }, 30_000);
  },
);
