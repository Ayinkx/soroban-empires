import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Contract, Keypair, StrKey, nativeToScVal, rpc } from '@stellar/stellar-sdk';
import {
  decodeContractEvents,
  fetchContractEvents,
  runIndexerPollCycle,
  startEventListener,
} from './eventListener';

vi.mock('./processor', () => ({
  processEvent: vi.fn(),
}));

import { processEvent } from './processor';

// ── Fixtures ───────────────────────────────────────────────────────────

const CONTRACT_ID = StrKey.encodeContract(Buffer.alloc(32, 1));
const PLAYER = Keypair.random().publicKey();

function makeRawEvent(overrides: Partial<rpc.Api.EventResponse> = {}): rpc.Api.EventResponse {
  return {
    id: '1-1',
    type: 'contract',
    ledger: 100,
    ledgerClosedAt: new Date().toISOString(),
    transactionIndex: 1,
    operationIndex: 0,
    inSuccessfulContractCall: true,
    txHash: 'deadbeef',
    contractId: new Contract(CONTRACT_ID),
    topic: [
      nativeToScVal('claimed', { type: 'symbol' }),
      nativeToScVal(PLAYER, { type: 'address' }),
    ],
    value: nativeToScVal(7, { type: 'u32' }),
    ...overrides,
  };
}

// ── decodeContractEvents ─────────────────────────────────────────────────────

describe('decodeContractEvents', () => {
  it('decodes topic symbols and addresses to native strings', () => {
    const [decoded] = decodeContractEvents([makeRawEvent()]);
    expect(decoded.topic).toEqual(['claimed', PLAYER]);
  });

  it('decodes the event value to its native type', () => {
    const [decoded] = decodeContractEvents([makeRawEvent()]);
    expect(decoded.value).toBe(7);
  });

  it('carries the contract id and ledger sequence through', () => {
    const [decoded] = decodeContractEvents([makeRawEvent({ ledger: 555 })]);
    expect(decoded.contractId).toBe(CONTRACT_ID);
    expect(decoded.ledgerSequence).toBe(555);
  });

  it('decodes an empty list to an empty list', () => {
    expect(decodeContractEvents([])).toEqual([]);
  });

  // ── Malformed event handling (#243) ───────────────────────────────────────

  it('handles events with missing contractId gracefully', () => {
    const malformedEvent = makeRawEvent({ contractId: undefined });
    const [decoded] = decodeContractEvents([malformedEvent]);
    expect(decoded.contractId).toBe('');
  });

  it('handles events with malformed topic values', () => {
    const emptyTopicEvent = makeRawEvent({ topic: [] });
    const [decoded] = decodeContractEvents([emptyTopicEvent]);
    expect(decoded.topic).toEqual([]);
  });

  it('decodes events with unexpected value types without throwing', () => {
    const complexValueEvent = makeRawEvent({
      value: nativeToScVal({ nested: { field: 'value' } }),
    });
    const [decoded] = decodeContractEvents([complexValueEvent]);
    expect(decoded.value).toBeDefined();
  });
});

// ── fetchContractEvents ──────────────────────────────────────────────────────

describe('fetchContractEvents', () => {
  it('requests contract-type events for the given contract ids starting at the given ledger', async () => {
    const getEvents = vi.fn().mockResolvedValue({ events: [], latestLedger: 100 });
    const server = { getEvents } as unknown as rpc.Server;

    await fetchContractEvents(server, [CONTRACT_ID], 50);

    expect(getEvents).toHaveBeenCalledWith({
      startLedger: 50,
      filters: [{ type: 'contract', contractIds: [CONTRACT_ID] }],
      limit: 100,
    });
  });

  it('paginates through a large ledger gap using response cursors', async () => {
    const getEvents = vi
      .fn()
      .mockResolvedValueOnce({
        events: [makeRawEvent({ ledger: 51 })],
        latestLedger: 100,
        cursor: 'page-2',
      })
      .mockResolvedValueOnce({
        events: [makeRawEvent({ ledger: 52 })],
        latestLedger: 100,
        cursor: 'page-3',
      })
      .mockResolvedValueOnce({ events: [makeRawEvent({ ledger: 53 })], latestLedger: 100 });
    const server = { getEvents } as unknown as rpc.Server;

    const response = await fetchContractEvents(server, [CONTRACT_ID], 50);

    expect(getEvents).toHaveBeenCalledTimes(3);
    expect(getEvents).toHaveBeenNthCalledWith(1, {
      startLedger: 50,
      filters: [{ type: 'contract', contractIds: [CONTRACT_ID] }],
      limit: 100,
    });
    expect(getEvents).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ cursor: 'page-2', limit: 100 }),
    );
    expect(getEvents).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ cursor: 'page-3', limit: 100 }),
    );
    expect(response.events).toHaveLength(3);
  });

  it('reads on through empty pages until the node repeats its cursor', async () => {
    // Recorded from testnet: each request scans about 10,000 ledgers.
    const getEvents = vi
      .fn()
      .mockResolvedValueOnce({ events: [], latestLedger: 100, cursor: 'scanned-40' })
      .mockResolvedValueOnce({ events: [makeRawEvent()], latestLedger: 100, cursor: 'scanned-80' })
      .mockResolvedValue({ events: [], latestLedger: 100, cursor: 'scanned-100' });
    const server = { getEvents } as unknown as rpc.Server;

    const response = await fetchContractEvents(server, [CONTRACT_ID], 50);

    expect(getEvents).toHaveBeenCalledTimes(4);
    expect(response.events).toHaveLength(1);
  });

  it('stops before RPC cursor pagination can loop indefinitely', async () => {
    let calls = 0;
    const getEvents = vi.fn(async () => ({
      events: [],
      latestLedger: 100,
      cursor: ['a', 'b'][calls++ % 2],
    }));
    const server = { getEvents } as unknown as rpc.Server;

    await expect(fetchContractEvents(server, [CONTRACT_ID], 50)).rejects.toThrow(/pagination/i);
  });
});

// ── runIndexerPollCycle ──────────────────────────────────────────────────────

describe('runIndexerPollCycle', () => {
  const tx = { query: vi.fn().mockResolvedValue({ rows: [] }) } as any;
  const getHealth = vi.fn().mockResolvedValue({ oldestLedger: 1, latestLedger: 100 });

  beforeEach(() => {
    vi.mocked(processEvent).mockClear();
  });

  it('persists every decoded event via the processor', async () => {
    const rawEvent = makeRawEvent();
    const server = {
      getHealth,
      getEvents: vi.fn().mockResolvedValue({ events: [rawEvent], latestLedger: 100 }),
    } as unknown as rpc.Server;

    await runIndexerPollCycle(server, tx, [CONTRACT_ID], 1);

    expect(processEvent).toHaveBeenCalledTimes(1);
    expect(processEvent).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ contractId: CONTRACT_ID }),
      undefined,
    );
  });

  it('persists large catches in bounded pages', async () => {
    const getEvents = vi
      .fn()
      .mockResolvedValueOnce({
        events: [makeRawEvent({ ledger: 51 })],
        latestLedger: 100,
        cursor: 'next',
      })
      .mockResolvedValueOnce({ events: [makeRawEvent({ ledger: 52 })], latestLedger: 100 });
    const server = { getEvents, getHealth } as unknown as rpc.Server;

    await runIndexerPollCycle(server, tx, [CONTRACT_ID], 50);

    expect(getEvents).toHaveBeenCalledTimes(2);
    expect(processEvent).toHaveBeenCalledTimes(2);
  });

  it('returns the ledger to resume from on the next cycle', async () => {
    const server = {
      getHealth,
      getEvents: vi.fn().mockResolvedValue({ events: [], latestLedger: 200 }),
    } as unknown as rpc.Server;

    const nextLedger = await runIndexerPollCycle(server, tx, [CONTRACT_ID], 1);

    expect(nextLedger).toBe(201);
  });

  it.each([
    ['a new database', 0],
    ['a cursor older than the node keeps', 42],
  ])('starts just after the oldest ledger the node has for %s', async (_case, cursor) => {
    const getEvents = vi.fn().mockResolvedValue({ events: [], latestLedger: 900 });
    getHealth.mockResolvedValueOnce({ oldestLedger: 500, latestLedger: 900 });
    const server = { getEvents, getHealth } as unknown as rpc.Server;

    await runIndexerPollCycle(server, tx, [CONTRACT_ID], cursor);

    expect(getEvents).toHaveBeenCalledWith(expect.objectContaining({ startLedger: 510 }));
  });

  it('asks for no events until a new ledger closes, because the node refuses that', async () => {
    const getEvents = vi.fn().mockResolvedValue({ events: [], latestLedger: 101 });
    const server = { getEvents, getHealth } as unknown as rpc.Server;

    expect(await runIndexerPollCycle(server, tx, [CONTRACT_ID], 101)).toBe(101);
    expect(getEvents).not.toHaveBeenCalled();

    getHealth.mockResolvedValueOnce({ oldestLedger: 1, latestLedger: 101 });
    expect(await runIndexerPollCycle(server, tx, [CONTRACT_ID], 101)).toBe(102);
  });
});

// ── startEventListener ───────────────────────────────────────────────────────

describe('startEventListener', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('advances the cursor returned by each poll cycle', async () => {
    const runPollCycle = vi.fn().mockResolvedValueOnce(11).mockResolvedValueOnce(21);

    startEventListener({ runPollCycle, startLedger: 1, pollIntervalMs: 1000 });

    await vi.advanceTimersByTimeAsync(1000);
    expect(runPollCycle).toHaveBeenNthCalledWith(1, 1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(runPollCycle).toHaveBeenNthCalledWith(2, 11);

    vi.useRealTimers();
  });

  it('waits for a slow poll cycle instead of starting another one', async () => {
    const slowCycle = () => new Promise<number>((resolve) => setTimeout(() => resolve(11), 2500));
    const runPollCycle = vi.fn().mockImplementationOnce(slowCycle).mockResolvedValue(21);

    startEventListener({ runPollCycle, startLedger: 1, pollIntervalMs: 1000 });

    await vi.advanceTimersByTimeAsync(3000);
    expect(runPollCycle.mock.calls).toEqual([[1]]);

    await vi.advanceTimersByTimeAsync(1000);
    expect(runPollCycle.mock.calls).toEqual([[1], [11]]);

    vi.useRealTimers();
  });

  it('stops polling once stop() is called', async () => {
    const runPollCycle = vi.fn().mockResolvedValue(1);
    const { stop } = startEventListener({ runPollCycle, startLedger: 1, pollIntervalMs: 1000 });

    stop();
    await vi.advanceTimersByTimeAsync(5000);

    expect(runPollCycle).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('reports errors from a failed poll cycle without stopping the loop', async () => {
    const onError = vi.fn();
    const runPollCycle = vi
      .fn()
      .mockRejectedValueOnce(new Error('rpc down'))
      .mockResolvedValueOnce(11);

    startEventListener({ runPollCycle, startLedger: 1, pollIntervalMs: 1000, onError });

    await vi.advanceTimersByTimeAsync(1000);
    expect(onError).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(runPollCycle).toHaveBeenCalledTimes(2);

    vi.useRealTimers();
  });

  // ── Malformed event handling (#243) ───────────────────────────────────────

  it('skips malformed events without crashing the indexer loop', async () => {
    const onError = vi.fn();
    const runPollCycle = vi
      .fn()
      .mockRejectedValueOnce(new Error('invalid event: missing topic'))
      .mockResolvedValueOnce(11);

    startEventListener({ runPollCycle, startLedger: 1, pollIntervalMs: 1000, onError });

    await vi.advanceTimersByTimeAsync(1000);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('invalid event') }),
    );

    await vi.advanceTimersByTimeAsync(1000);
    expect(runPollCycle).toHaveBeenCalledTimes(2);

    vi.useRealTimers();
  });
});
