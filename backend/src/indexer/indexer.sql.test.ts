import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Contract, Keypair, nativeToScVal, rpc, xdr } from '@stellar/stellar-sdk';
import { Pool } from 'pg';
import { fetchAllianceById, fetchIndexerCursor, fetchPlayerByAddress } from '../db/queries';
import { log } from '../logger';
import { TEST_GALAXY_MAP } from '../testing/ledgerEntries';
import { createTestDb } from '../testing/testDb';
import { EventListenerHandle } from './eventListener';
import { startIndexer } from './indexer';

vi.mock('../logger', () => ({ log: vi.fn() }));

const LEDGER = 1_200;
const LATEST_LEDGER = 1_234;

const symbol = (name: string) => nativeToScVal(name, { type: 'symbol' });
const u32 = (value: number) => nativeToScVal(value, { type: 'u32' });
const newPlayer = () => Keypair.random().publicKey();

/** One galaxy-map event about a player, as the RPC client returns it. */
function playerEvent(topic: string, player: string, value: xdr.ScVal): rpc.Api.EventResponse {
  return {
    id: '1-1',
    type: 'contract',
    ledger: LEDGER,
    ledgerClosedAt: '2026-11-20T12:00:00Z',
    transactionIndex: 0,
    operationIndex: 0,
    inSuccessfulContractCall: true,
    txHash: '0'.repeat(64),
    contractId: new Contract(TEST_GALAXY_MAP),
    topic: [symbol(topic), nativeToScVal(player, { type: 'address' })],
    value,
  };
}

const allianceCreated = (leader: string, id: number, name: string) =>
  playerEvent(
    'alliance_created',
    leader,
    xdr.ScVal.scvVec([u32(id), nativeToScVal(name, { type: 'string' })]),
  );
const allianceJoined = (player: string, id: number) =>
  playerEvent('alliance_joined', player, u32(id));
const systemClaimed = (player: string, id: number) => playerEvent('claimed', player, u32(id));

// Runs the real indexer against a real Postgres engine. Only the node is a stand-in.
describe('indexer on a real database', () => {
  let db: Pool;
  let indexer: EventListenerHandle | undefined;
  let runningCycles = 0;
  const onError = vi.fn();

  beforeAll(async () => {
    db = await createTestDb();
    const connect = db.connect.bind(db) as () => Promise<{ query: Pool['query'] }>;
    db.connect = (async () => {
      runningCycles += 1;
      return { ...(await connect()), release: () => (runningCycles -= 1) };
    }) as never;
  }, 60_000);

  afterEach(async () => {
    indexer?.stop();
    // stop() does not wait for a running cycle, which would save its cursor after the cleanup.
    await vi.waitFor(() => expect(runningCycles).toBe(0));
    vi.restoreAllMocks();
    vi.clearAllMocks();
    await db.query('TRUNCATE players, alliances, notifications, indexer_state CASCADE');
  });

  afterAll(() => db?.end());

  async function indexEvents(events: rpc.Api.EventResponse[]) {
    vi.spyOn(rpc.Server.prototype, 'getHealth').mockResolvedValue({
      status: 'healthy',
      latestLedger: LATEST_LEDGER,
      oldestLedger: 1_000,
      ledgerRetentionWindow: 234,
    } as rpc.Api.GetHealthResponse);
    vi.spyOn(rpc.Server.prototype, 'getEvents').mockResolvedValue({
      events,
      latestLedger: LATEST_LEDGER,
    } as rpc.Api.GetEventsResponse);

    indexer = await startIndexer({
      db,
      rpcUrl: 'https://rpc',
      contractIds: [TEST_GALAXY_MAP],
      pollIntervalMs: 20,
      onError,
    });
  }

  const waitForSavedCursor = () =>
    vi.waitFor(async () => expect(await fetchIndexerCursor(db)).toBe(LATEST_LEDGER + 1), 3_000);

  it.each([
    ['is longer than its column', '🚀'.repeat(65), '🚀'.repeat(64)],
    ['has a character Postgres cannot store', 'Star\0League', 'StarLeague'],
  ])('indexes an alliance whose name %s, and its members', async (_case, name, storedName) => {
    const [leader, member] = [newPlayer(), newPlayer()];

    await indexEvents([allianceCreated(leader, 0, name), allianceJoined(member, 0)]);
    await waitForSavedCursor();

    const alliance = await fetchAllianceById(db, 0);
    expect(alliance).toMatchObject({ name: storedName, leader, member_count: 2 });
    expect(onError).not.toHaveBeenCalled();
  });

  it('skips and logs an event that cannot be stored, and keeps the others', async () => {
    const [before, stranger, after] = [newPlayer(), newPlayer(), newPlayer()];

    // Alliance 9 is not in the database, so nobody can be stored as its member.
    await indexEvents([
      systemClaimed(before, 1),
      allianceJoined(stranger, 9),
      systemClaimed(after, 2),
    ]);
    await waitForSavedCursor();

    expect(await fetchPlayerByAddress(db, before)).toMatchObject({ systems_owned: 1 });
    expect(await fetchPlayerByAddress(db, after)).toMatchObject({ systems_owned: 1 });
    expect(onError).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('error', 'Skipped an event that cannot be stored', {
      contractId: TEST_GALAXY_MAP,
      ledger: LEDGER,
      topic: ['alliance_joined', stranger],
      error: expect.stringContaining('foreign key'),
    });
  });

  it.each([
    ['a full disk', Object.assign(new Error('could not extend file'), { code: '53100' })],
    ['a lost connection', Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })],
    ['an error without a code', new Error('Connection terminated unexpectedly')],
  ])('undoes the cycle and reads it again after %s', async (_case, failure) => {
    const [first, second] = [newPlayer(), newPlayer()];
    const connect = db.connect.bind(db) as () => Promise<{ query: Pool['query'] }>;
    let hasFailed = false;
    vi.spyOn(db, 'connect').mockImplementation(async () => {
      const client = await connect();
      const query = async (text: string, values?: unknown[]) => {
        if (!hasFailed && values?.includes(second)) {
          hasFailed = true;
          throw failure;
        }
        return client.query(text, values);
      };
      return { ...client, query } as never;
    });

    await indexEvents([systemClaimed(first, 1), systemClaimed(second, 2)]);
    await waitForSavedCursor();

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(failure);
    // Read twice, counted once.
    expect(await fetchPlayerByAddress(db, first)).toMatchObject({ systems_owned: 1 });
    expect(await fetchPlayerByAddress(db, second)).toMatchObject({ systems_owned: 1 });
    expect(log).not.toHaveBeenCalled();
  });
});
