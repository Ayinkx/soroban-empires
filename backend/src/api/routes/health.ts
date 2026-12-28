import { Router } from 'express';
import { Pool } from 'pg';

type CheckResult = 'ok' | 'unreachable' | 'not_configured';

interface HealthChecks {
  database: CheckResult;
  rpc: CheckResult;
}

const RPC_TIMEOUT_MS = 3000;

/**
 * Health endpoints for orchestrators and uptime monitors.
 *
 * - `/liveness` only says the process is up, so it never checks a dependency.
 * - `/readiness` says whether to send traffic here: 503 if a dependency is down.
 * - `/` reports the same checks as readiness, for older monitors.
 */
export function createHealthRouter(db: Pool, rpcUrl: string | undefined): Router {
  const router = Router();

  router.get('/liveness', (_req, res) => {
    res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  router.get('/readiness', async (_req, res) => {
    const checks = await runChecks(db, rpcUrl);
    const ready = isHealthy(checks);
    res.status(ready ? 200 : 503).json({
      status: ready ? 'ready' : 'not_ready',
      checks,
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/', async (_req, res) => {
    const checks = await runChecks(db, rpcUrl);
    const healthy = isHealthy(checks);
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      checks,
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}

async function runChecks(db: Pool, rpcUrl: string | undefined): Promise<HealthChecks> {
  const [database, rpc] = await Promise.all([checkDatabase(db), checkRpc(rpcUrl)]);
  return { database, rpc };
}

/** The indexer is optional, so an RPC that is not configured is not a failure. */
function isHealthy(checks: HealthChecks): boolean {
  return checks.database === 'ok' && checks.rpc !== 'unreachable';
}

async function checkDatabase(db: Pool): Promise<CheckResult> {
  try {
    await db.query('SELECT 1');
    return 'ok';
  } catch {
    return 'unreachable';
  }
}

async function checkRpc(rpcUrl: string | undefined): Promise<CheckResult> {
  if (!rpcUrl) {
    return 'not_configured';
  }
  try {
    const response = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLatestLedger', params: {} }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
    return response.ok ? 'ok' : 'unreachable';
  } catch {
    return 'unreachable';
  }
}
