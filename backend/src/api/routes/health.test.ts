import { describe, it, expect, vi, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createHealthRouter } from './health';

const RPC_URL = 'https://rpc.example';

function buildApp({ databaseUp = true, rpcUrl }: { databaseUp?: boolean; rpcUrl?: string }) {
  const query = databaseUp
    ? vi.fn().mockResolvedValue({ rows: [] })
    : vi.fn().mockRejectedValue(new Error('connection refused'));
  const app = express();
  app.use('/health', createHealthRouter({ query } as never, rpcUrl));
  return { app, query };
}

function stubRpc(respond: () => Promise<{ ok: boolean }>) {
  const fetchMock = vi.fn(respond);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('GET /health/liveness', () => {
  it('answers 200 without checking the database, even when it is down', async () => {
    const { app, query } = buildApp({ databaseUp: false });

    const res = await request(app).get('/health/liveness');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(query).not.toHaveBeenCalled();
  });
});

describe('GET /health/readiness', () => {
  it('is ready with only a database, because the indexer is optional', async () => {
    const res = await request(buildApp({}).app).get('/health/readiness');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'ready',
      checks: { database: 'ok', rpc: 'not_configured' },
    });
  });

  it('is ready when the database and the configured RPC both answer', async () => {
    const fetchMock = stubRpc(() => Promise.resolve({ ok: true }));

    const res = await request(buildApp({ rpcUrl: RPC_URL }).app).get('/health/readiness');

    expect(res.status).toBe(200);
    expect(res.body.checks).toEqual({ database: 'ok', rpc: 'ok' });
    expect(fetchMock).toHaveBeenCalledWith(RPC_URL, expect.anything());
  });

  it.each([
    ['answers with an error', () => Promise.resolve({ ok: false })],
    ['cannot be reached', () => Promise.reject(new Error('timeout'))],
  ])('is not ready when the configured RPC %s', async (_case, respond) => {
    stubRpc(respond);

    const res = await request(buildApp({ rpcUrl: RPC_URL }).app).get('/health/readiness');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'not_ready', checks: { rpc: 'unreachable' } });
  });

  it('is not ready when the database is down', async () => {
    const res = await request(buildApp({ databaseUp: false }).app).get('/health/readiness');

    expect(res.status).toBe(503);
    expect(res.body.checks.database).toBe('unreachable');
  });
});

describe('GET /health', () => {
  it('reports ok with only a database', async () => {
    const res = await request(buildApp({}).app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('reports degraded when the database is down', async () => {
    const res = await request(buildApp({ databaseUp: false }).app).get('/health');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
  });
});
