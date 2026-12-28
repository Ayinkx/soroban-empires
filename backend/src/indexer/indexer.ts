import { rpc } from '@stellar/stellar-sdk';
import { Pool } from 'pg';
import { runIndexerPollCycle, startEventListener, EventListenerHandle } from './eventListener';
import { inTransaction } from '../db/pool';
import { fetchIndexerCursor, saveIndexerCursor } from '../db/queries';
import { ContractEvent, EventBroadcaster } from './processor';
import { syncGalaxy } from './galaxySync';
import { CircuitBreaker, CircuitState } from './circuitBreaker';
import { log } from '../logger';

/** A poll cycle that returns the ledger the next cycle should resume from. */
export type PollCycle = (startLedger: number) => Promise<number>;

/**
 * Wraps a poll cycle so the resume ledger is persisted after each successful
 * run, letting a restart continue from the last processed ledger instead of
 * replaying from scratch.
 */
export function createPersistingPollCycle(
  runPollCycle: PollCycle,
  saveCursor: (ledger: number) => Promise<void>,
): PollCycle {
  return async (startLedger: number) => {
    const nextLedger = await runPollCycle(startLedger);
    await saveCursor(nextLedger);
    return nextLedger;
  };
}

export interface StartIndexerOptions {
  db: Pool;
  rpcUrl: string;
  contractIds: string[];
  /** The galaxy-map contract. Its star systems are copied into the database. */
  galaxyMapId?: string;
  pollIntervalMs: number;
  onError?: (err: unknown) => void;
  /**
   * Permits a plain-http RPC URL. Only for local nodes and test doubles —
   * the stellar-sdk refuses non-https endpoints by default.
   */
  allowHttp?: boolean;
  /**
   * Optional WebSocket broadcaster (#220). When provided, the indexer will
   * call it after each event is persisted so connected clients receive a push.
   */
  broadcast?: EventBroadcaster;
}

/**
 * Reads the persisted ledger cursor and starts the event listener loop, with
 * each cycle's cursor written back so it survives a restart. Includes a circuit
 * breaker to protect against RPC failures (#232).
 */
export async function startIndexer(options: StartIndexerOptions): Promise<EventListenerHandle> {
  const server = new rpc.Server(options.rpcUrl, { allowHttp: options.allowHttp ?? false });
  const startLedger = await fetchIndexerCursor(options.db);

  // Circuit breaker: open after 5 consecutive failures, retry after 30s cooldown
  const circuitBreaker = new CircuitBreaker({
    failureThreshold: 5,
    cooldownMs: 30_000,
    onStateChange: (state: CircuitState) => {
      log('warn', `RPC circuit breaker state changed`, { state });
    },
  });

  const { db, galaxyMapId } = options;
  let isGalaxyStale = true;
  const noteGalaxyChange = (events: ContractEvent[]) => {
    isGalaxyStale ||= events.some((event) => event.contractId === galaxyMapId);
  };

  // The events and the cursor are saved together. A cycle that fails halfway is
  // read again from its start, and must not count its first events twice.
  const pollAndSaveCursor = (startLedger: number) =>
    inTransaction(db, (tx) =>
      createPersistingPollCycle(
        (ledger) =>
          runIndexerPollCycle(
            server,
            tx,
            options.contractIds,
            ledger,
            options.broadcast,
            circuitBreaker,
            noteGalaxyChange,
          ),
        (ledger) => saveIndexerCursor(tx, ledger),
      )(startLedger),
    );

  return startEventListener({
    runPollCycle: async (ledger) => {
      const nextLedger = await pollAndSaveCursor(ledger);
      if (galaxyMapId && isGalaxyStale) {
        try {
          await syncGalaxy(server, db, galaxyMapId);
          isGalaxyStale = false;
        } catch (err) {
          // The events are saved already, so only the sync is tried again next cycle.
          options.onError?.(err);
        }
      }
      return nextLedger;
    },
    startLedger,
    pollIntervalMs: options.pollIntervalMs,
    onError: options.onError,
  });
}
