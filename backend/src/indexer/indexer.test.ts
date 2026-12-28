import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./galaxySync', () => ({ syncGalaxy: vi.fn() }));

vi.mock('@stellar/stellar-sdk', () => ({
  rpc: {
    Server: vi.fn().mockImplementation(function (this: unknown) {
      return { mock: 'server' };
    }),
  },
}));

vi.mock('./eventListener', () => ({
  runIndexerPollCycle: vi.fn(),
  startEventListener: vi.fn().mockReturnValue({ stop: vi.fn() }),
}));

vi.mock('../db/queries', () => ({
  fetchIndexerCursor: vi.fn(),
  saveIndexerCursor: vi.fn(),
}));

import { createPersistingPollCycle, startIndexer } from './indexer';
import { rpc } from '@stellar/stellar-sdk';
import { runIndexerPollCycle, startEventListener } from './eventListener';
import { syncGalaxy } from './galaxySync';
import { fetchIndexerCursor, saveIndexerCursor } from '../db/queries';

/** The connection that a poll cycle's transaction runs on. */
const tx = { query: vi.fn().mockResolvedValue({ rows: [] }), release: vi.fn() };
const db = { connect: vi.fn().mockResolvedValue(tx) } as any;
const contractIds = ['C1', 'C2'];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(startEventListener).mockReturnValue({ stop: vi.fn() });
  vi.mocked(runIndexerPollCycle).mockReset();
  vi.mocked(syncGalaxy).mockReset();
});

// ── createPersistingPollCycle ────────────────────────────────────────────────

describe('createPersistingPollCycle', () => {
  it('persists the ledger returned by the wrapped poll cycle', async () => {
    const runPollCycle = vi.fn().mockResolvedValue(42);
    const saveCursor = vi.fn().mockResolvedValue(undefined);

    const nextLedger = await createPersistingPollCycle(runPollCycle, saveCursor)(7);

    expect(runPollCycle).toHaveBeenCalledWith(7);
    expect(saveCursor).toHaveBeenCalledWith(42);
    expect(nextLedger).toBe(42);
  });

  it('does not persist when the poll cycle fails', async () => {
    const runPollCycle = vi.fn().mockRejectedValue(new Error('rpc down'));
    const saveCursor = vi.fn();

    await expect(createPersistingPollCycle(runPollCycle, saveCursor)(7)).rejects.toThrow(
      'rpc down',
    );
    expect(saveCursor).not.toHaveBeenCalled();
  });
});

// ── startIndexer ─────────────────────────────────────────────────────────────

describe('startIndexer', () => {
  it('starts the listener from the persisted cursor', async () => {
    vi.mocked(fetchIndexerCursor).mockResolvedValue(123);

    const handle = await startIndexer({
      db,
      rpcUrl: 'https://rpc',
      contractIds,
      pollIntervalMs: 1000,
    });

    expect(fetchIndexerCursor).toHaveBeenCalledWith(db);
    expect(startEventListener).toHaveBeenCalledWith(
      expect.objectContaining({ startLedger: 123, pollIntervalMs: 1000 }),
    );
    expect(handle).toEqual({ stop: expect.any(Function) });
  });

  describe('galaxy sync', () => {
    /** Starts the indexer and returns its poll cycle, which reads `events` each time. */
    async function startWithEvents(events: { contractId: string }[], onError = vi.fn()) {
      vi.mocked(fetchIndexerCursor).mockResolvedValue(200);
      vi.mocked(runIndexerPollCycle).mockImplementation(async (...args) => {
        args[6]?.(events as never);
        return 201;
      });
      await startIndexer({
        db,
        rpcUrl: 'https://rpc',
        contractIds,
        galaxyMapId: 'C1',
        pollIntervalMs: 1000,
        onError,
      });
      return vi.mocked(startEventListener).mock.calls[0][0].runPollCycle;
    }

    it('runs once at the start, then only after galaxy-map events', async () => {
      const events: { contractId: string }[] = [];
      const poll = await startWithEvents(events);

      await poll(200);
      expect(syncGalaxy).toHaveBeenCalledTimes(1);
      expect(syncGalaxy).toHaveBeenCalledWith(expect.anything(), db, 'C1');

      events.push({ contractId: 'C2' });
      await poll(201);
      expect(syncGalaxy).toHaveBeenCalledTimes(1);

      events.push({ contractId: 'C1' });
      await poll(201);
      expect(syncGalaxy).toHaveBeenCalledTimes(2);
    });

    it('reports a failure, keeps the cursor, and tries again next cycle', async () => {
      const onError = vi.fn();
      const poll = await startWithEvents([], onError);
      vi.mocked(syncGalaxy).mockRejectedValueOnce(new Error('rpc down'));

      await expect(poll(200)).resolves.toBe(201);
      expect(onError).toHaveBeenCalledWith(new Error('rpc down'));
      expect(saveIndexerCursor).toHaveBeenCalledWith(tx, 201);

      await poll(201);
      expect(syncGalaxy).toHaveBeenCalledTimes(2);
    });
  });

  it('persists the ledger after each poll cycle it runs', async () => {
    vi.mocked(fetchIndexerCursor).mockResolvedValue(1);
    vi.mocked(runIndexerPollCycle).mockResolvedValue(50);

    await startIndexer({ db, rpcUrl: 'https://rpc', contractIds, pollIntervalMs: 1000 });

    const options = vi.mocked(startEventListener).mock.calls[0][0];
    await options.runPollCycle(200);

    expect(runIndexerPollCycle).toHaveBeenCalledWith(
      expect.anything(),
      tx,
      contractIds,
      200,
      undefined,
      expect.anything(),
      expect.any(Function),
    );
    expect(saveIndexerCursor).toHaveBeenCalledWith(tx, 50);
  });

  it('passes allowHttp through to the RPC client, off by default', async () => {
    vi.mocked(fetchIndexerCursor).mockResolvedValue(1);

    await startIndexer({ db, rpcUrl: 'https://rpc', contractIds, pollIntervalMs: 1000 });
    await startIndexer({
      db,
      rpcUrl: 'http://localhost:8000',
      contractIds,
      pollIntervalMs: 1000,
      allowHttp: true,
    });

    expect(rpc.Server).toHaveBeenNthCalledWith(1, 'https://rpc', { allowHttp: false });
    expect(rpc.Server).toHaveBeenNthCalledWith(2, 'http://localhost:8000', { allowHttp: true });
  });

  // ── Malformed event resilience (#243) ─────────────────────────────────────

  it('continues indexing after a malformed event causes a decode error', async () => {
    vi.mocked(fetchIndexerCursor).mockResolvedValue(1);
    vi.mocked(runIndexerPollCycle)
      .mockRejectedValueOnce(new Error('decode failed: invalid XDR'))
      .mockResolvedValueOnce(50);

    const onError = vi.fn();
    await startIndexer({ db, rpcUrl: 'https://rpc', contractIds, pollIntervalMs: 1000, onError });

    const options = vi.mocked(startEventListener).mock.calls[0][0];

    // First cycle fails due to malformed event
    await options.runPollCycle(1).catch(() => {});

    // Second cycle succeeds
    const nextLedger = await options.runPollCycle(1);
    expect(nextLedger).toBe(50);
  });
});
