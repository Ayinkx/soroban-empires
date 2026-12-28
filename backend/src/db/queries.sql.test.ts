import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { createTestDb } from '../testing/testDb';
import { inTransaction } from './pool';
import {
  clearFleetSnapshot,
  closeTradeOffer,
  fetchBattleById,
  fetchFleetSnapshot,
  fetchOpenTradeOffers,
  fetchOpenTradeOffersByMaker,
  fetchPlayerByAddress,
  saveBattle,
  saveTradeOffer,
  upsertFleetSnapshot,
} from './queries';

// Runs the queries against a real Postgres engine. queries.test.ts only checks
// the text and parameters that are sent.
describe('queries on a real database', () => {
  let db: Pool;
  beforeAll(async () => {
    db = await createTestDb();
  }, 60_000);
  afterAll(() => db?.end());

  it('counts a battle once for both players, even when it is processed again', async () => {
    await saveBattle(db, 1, 'GATK', 'GDEF', 3, 'GATK', 5, 100);
    await saveBattle(db, 1, 'GATK', 'GDEF', 3, 'GATK', 5, 100);
    await saveBattle(db, 2, 'GATK', 'GDEF', 3, 'GDEF', 2, 101);

    expect(await fetchBattleById(db, 1)).toMatchObject({ winner: 'GATK', rounds: 5 });
    const record = { battles_won: 1, battles_lost: 1 };
    expect(await fetchPlayerByAddress(db, 'GATK')).toMatchObject(record);
    expect(await fetchPlayerByAddress(db, 'GDEF')).toMatchObject(record);
  });

  it('lists open trades, hides expired ones, and still shows them to their maker', async () => {
    const now = Math.floor(Date.now() / 1000);
    const offer = (offer_id: string, expires_at: number) => ({
      offer_id,
      maker: 'GMAKER',
      offer_resource: 'Iron',
      offer_amount: '170141183460469231731687303715884105727',
      want_resource: 'Energy',
      want_amount: '25',
      created_at: now - 60,
      expires_at,
    });
    await saveTradeOffer(db, offer('1', now + 600), 100);
    await saveTradeOffer(db, offer('2', now - 1), 101);
    await saveTradeOffer(db, offer('3', now + 600), 102);
    const ids = (offers: { offer_id: string }[]) => offers.map((o) => o.offer_id);

    expect(ids(await fetchOpenTradeOffers(db))).toEqual(['3', '1']);
    expect(ids(await fetchOpenTradeOffers(db, 1, 1))).toEqual(['1']);
    expect(ids(await fetchOpenTradeOffersByMaker(db, 'GMAKER'))).toEqual(['3', '2', '1']);
    expect(await fetchOpenTradeOffersByMaker(db, 'GOTHER')).toEqual([]);

    await closeTradeOffer(db, '3', 'accepted');
    // Reading the same event again must not open the offer again.
    await saveTradeOffer(db, offer('3', now + 600), 102);

    const open = await fetchOpenTradeOffers(db);
    expect(open).toEqual([{ ...offer('1', now + 600), status: 'open' }]);
  });

  it('keeps nothing from a transaction that fails halfway', async () => {
    const buildThenFail = inTransaction(db, async (tx) => {
      await upsertFleetSnapshot(tx, 'GHALFWAY', 'Scout', 4);
      throw new Error('connection lost');
    });
    await expect(buildThenFail).rejects.toThrow('connection lost');
    expect(await fetchFleetSnapshot(db, 'GHALFWAY')).toBeNull();

    // Reading the same events again then counts them once.
    await inTransaction(db, (tx) => upsertFleetSnapshot(tx, 'GHALFWAY', 'Scout', 4));
    expect(await fetchFleetSnapshot(db, 'GHALFWAY')).toMatchObject({ scouts: 4 });
  });

  it('sets a fleet to zero when it is reset', async () => {
    await upsertFleetSnapshot(db, 'GPLAYER', 'Scout', 4);

    await clearFleetSnapshot(db, 'GPLAYER');

    expect(await fetchFleetSnapshot(db, 'GPLAYER')).toMatchObject({ scouts: 0, fighters: 0 });
  });
});
