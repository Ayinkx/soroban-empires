import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { fetchOpenTradeOffers, fetchOpenTradeOffersByMaker } from '../../db/queries';
import { errorHandler } from '../middleware/errorHandler';
import { createEventsRouter } from './events';
import { createTradeRouter } from './trade';

vi.mock('../../logger', () => ({ log: vi.fn() }));
vi.mock('../../db/queries', () => ({
  fetchOpenTradeOffers: vi.fn(),
  fetchOpenTradeOffersByMaker: vi.fn().mockResolvedValue([]),
  fetchRecentGalaxyEvents: vi.fn().mockResolvedValue([]),
}));

const db = {} as never;

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/trades', createTradeRouter(db));
  app.use('/events', createEventsRouter(db));
  app.use(errorHandler);
  return app;
}

beforeEach(() => vi.mocked(fetchOpenTradeOffers).mockReset().mockResolvedValue([]));

describe('GET /trades', () => {
  it('returns the open offers with the page that was used', async () => {
    const offer = { offer_id: '7', maker: 'GMAKER', status: 'open' };
    vi.mocked(fetchOpenTradeOffers).mockResolvedValue([offer] as never);

    const res = await request(buildApp()).get('/trades?limit=5&offset=10');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ trades: [offer], limit: 5, offset: 10 });
    expect(fetchOpenTradeOffers).toHaveBeenCalledWith(db, 5, 10);
  });

  it("returns one player's offers when a maker is given", async () => {
    const maker = 'G' + 'A'.repeat(55);

    const res = await request(buildApp()).get(`/trades?maker=${maker}`);

    expect(res.status).toBe(200);
    expect(fetchOpenTradeOffersByMaker).toHaveBeenCalledWith(db, maker, 20, 0);
    expect(fetchOpenTradeOffers).not.toHaveBeenCalled();
  });

  it('rejects a maker that is not a Stellar address', async () => {
    const res = await request(buildApp()).get('/trades?maker=someone');

    expect(res.status).toBe(400);
  });

  // An offer moves real assets, so only a signed contract call may change one.
  it.each(['/trades', '/trades/7/accept'])('has no POST %s endpoint', async (path) => {
    const res = await request(buildApp()).post(path).send({ maker: 'GMAKER', taker: 'GTAKER' });

    expect(res.status).toBe(404);
  });
});

describe('page parameters of GET /trades and GET /events', () => {
  it.each(['/trades', '/events'])('%s rejects invalid values with a 400', async (path) => {
    for (const query of ['limit=-1', 'limit=0', 'limit=101', 'limit=abc', 'offset=-5']) {
      const res = await request(buildApp()).get(`${path}?${query}`);
      expect(res.status, query).toBe(400);
    }
    expect(fetchOpenTradeOffers).not.toHaveBeenCalled();
  });
});
