import { rpc, xdr, scValToNative } from '@stellar/stellar-sdk';
import { Pool } from 'pg';
import { processEvent, ContractEvent, EventBroadcaster } from './processor';
import { CircuitBreaker } from './circuitBreaker';
import { isRejectedData } from '../db/pool';
import { log } from '../logger';

// ── Decoding ───────────────────────────────────────────────────────────

/** Converts a raw XDR event topic into its native string values */
function decodeEventTopic(topic: xdr.ScVal[]): string[] {
  return topic.map((scVal) => String(scValToNative(scVal)));
}

/** Converts a raw XDR event value into its native JS representation */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- scValToNative is untyped
function decodeEventValue(value: xdr.ScVal): any {
  return scValToNative(value);
}

/** Converts one raw Soroban RPC event into the ContractEvent shape the processor expects */
function decodeContractEvent(raw: rpc.Api.EventResponse): ContractEvent {
  return {
    contractId: raw.contractId?.contractId() ?? '',
    topic: decodeEventTopic(raw.topic),
    value: decodeEventValue(raw.value),
    ledgerSequence: raw.ledger,
  };
}

/** Converts a batch of raw Soroban RPC events into ContractEvent records */
export function decodeContractEvents(rawEvents: rpc.Api.EventResponse[]): ContractEvent[] {
  return rawEvents.map(decodeContractEvent);
}

// ── Fetching ───────────────────────────────────────────────────────────

const INDEXER_PAGE_SIZE = 100;
const INDEXER_MAX_PAGES = 1000;

/**
 * Fetches contract events in bounded pages, following the RPC cursor. A page can
 * be empty before the end, because the node scans a limited ledger range at once.
 */
export async function fetchContractEvents(
  server: rpc.Server,
  contractIds: string[],
  startLedger: number,
  circuitBreaker?: CircuitBreaker,
): Promise<rpc.Api.GetEventsResponse> {
  let cursor: string | undefined;
  const events: rpc.Api.EventResponse[] = [];
  const seenCursors = new Set<string>();

  for (let page = 0; page < INDEXER_MAX_PAGES; page++) {
    const filters: rpc.Api.EventFilter[] = [{ type: 'contract', contractIds }];
    const fetchFn = () => {
      // The RPC API rejects mixing a cursor with a ledger range.
      const request: rpc.Api.GetEventsRequest = cursor
        ? { filters, cursor, limit: INDEXER_PAGE_SIZE }
        : { filters, startLedger, limit: INDEXER_PAGE_SIZE };
      return server.getEvents(request);
    };

    const response = circuitBreaker ? await circuitBreaker.execute(fetchFn) : await fetchFn();

    events.push(...response.events);

    // At the end, the node repeats the cursor it was given.
    if (!response.cursor || response.cursor === cursor) {
      return { ...response, events };
    }
    if (seenCursors.has(response.cursor)) {
      throw new Error(
        'RPC pagination cursor did not advance; aborting indexer catch-up pagination',
      );
    }

    seenCursors.add(response.cursor);
    cursor = response.cursor;
  }

  throw new Error(`Indexer catch-up exceeded ${INDEXER_MAX_PAGES} RPC pages; aborting pagination`);
}

// ── Persisting ───────────────────────────────────────────────────────────

/**
 * Stores one event inside the cycle's transaction. If Postgres refuses its data,
 * the event is logged and skipped, because it would be refused again every time.
 * Any other failure undoes the whole cycle, which is then read again.
 */
async function persistContractEvent(
  tx: Pool,
  event: ContractEvent,
  broadcast?: EventBroadcaster,
): Promise<void> {
  await tx.query('SAVEPOINT contract_event');
  try {
    await processEvent(tx, event, broadcast);
  } catch (err) {
    if (!isRejectedData(err)) throw err;
    await tx.query('ROLLBACK TO SAVEPOINT contract_event');
    log('error', 'Skipped an event that cannot be stored', {
      contractId: event.contractId,
      ledger: event.ledgerSequence,
      topic: event.topic,
      error: String(err),
    });
  }
  await tx.query('RELEASE SAVEPOINT contract_event');
}

/** Hands each decoded event to the processor, in order, so DB writes stay sequential. */
async function persistContractEvents(
  tx: Pool,
  events: ContractEvent[],
  broadcast?: EventBroadcaster,
): Promise<void> {
  for (const event of events) {
    await persistContractEvent(tx, event, broadcast);
  }
}

// ── Poll cycle ───────────────────────────────────────────────────────────

/** Ledgers to stay clear of the oldest one, which the node may drop at any moment. */
const RETENTION_MARGIN_LEDGERS = 10;

/**
 * Runs one poll cycle, fetching and persisting all event pages for the ledger range.
 * `tx` must be a connection with an open transaction.
 */
export async function runIndexerPollCycle(
  server: rpc.Server,
  tx: Pool,
  contractIds: string[],
  startLedger: number,
  broadcast?: EventBroadcaster,
  circuitBreaker?: CircuitBreaker,
  onEvents?: (events: ContractEvent[]) => void,
): Promise<number> {
  // The node only accepts a start between its oldest and its latest ledger.
  const fetchHealth = () => server.getHealth();
  const health = await (circuitBreaker ? circuitBreaker.execute(fetchHealth) : fetchHealth());
  if (startLedger > health.latestLedger) {
    return startLedger; // No ledger has closed since the last cycle.
  }
  // A new database, or one that was offline for days, starts before the oldest ledger.
  const fromLedger = Math.max(startLedger, health.oldestLedger + RETENTION_MARGIN_LEDGERS);

  const response = await fetchContractEvents(server, contractIds, fromLedger, circuitBreaker);
  const events = decodeContractEvents(response.events);

  await persistContractEvents(tx, events, broadcast);
  onEvents?.(events);

  return response.latestLedger + 1;
}

// ── Listener loop ───────────────────────────────────────────────────────────

export interface EventListenerHandle {
  stop: () => void;
}

export interface EventListenerOptions {
  runPollCycle: (startLedger: number) => Promise<number>;
  startLedger: number;
  pollIntervalMs: number;
  onError?: (err: unknown) => void;
}

/** Starts polling for new contract events on a fixed interval. */
export function startEventListener(options: EventListenerOptions): EventListenerHandle {
  let cursor = options.startLedger;
  let stopped = false;
  let isPolling = false;

  const tick = async () => {
    // A second cycle from the same cursor would process the same events twice.
    if (stopped || isPolling) return;
    isPolling = true;
    try {
      cursor = await options.runPollCycle(cursor);
    } catch (err) {
      options.onError?.(err);
    } finally {
      isPolling = false;
    }
  };

  const timer = setInterval(tick, options.pollIntervalMs);

  return {
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
  };
}

// ── Cursor persistence ───────────────────────────────────────────────────
// The listener cursor is persisted to Postgres by startIndexer. It advances only
// after a successful complete poll cycle.
