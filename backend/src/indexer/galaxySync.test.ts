import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { rpc, xdr } from '@stellar/stellar-sdk';
import { Pool } from 'pg';
import { fetchAllStarSystems, fetchPlayerByAddress } from '../db/queries';
import { galaxyInstanceEntry, starSystemEntry, TEST_GALAXY_MAP } from '../testing/ledgerEntries';
import { createTestDb } from '../testing/testDb';
import { syncGalaxy } from './galaxySync';

const ALICE = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

/** An RPC server that answers with the galaxy's own entries, in key order. */
function serverWith(gridSize: number, systems: xdr.LedgerEntryData[]) {
  const getLedgerEntries = vi.fn(async (...keys: xdr.LedgerKey[]) => {
    const isInstance = keys.length === 1;
    const data = isInstance ? [galaxyInstanceEntry(TEST_GALAXY_MAP, gridSize)] : systems;
    return { entries: data.map((val) => ({ val })) };
  });
  return { server: { getLedgerEntries } as unknown as rpc.Server, getLedgerEntries };
}

const galaxy = (owners: Record<number, string>, upgraded: number[] = []) =>
  [0, 1, 2, 3].map((id) =>
    starSystemEntry(TEST_GALAXY_MAP, id, {
      gridSize: 2,
      owner: owners[id] ?? null,
      upgradeLevel: upgraded.includes(id) ? 1 : 0,
    }),
  );

describe('syncGalaxy', () => {
  let db: Pool;
  beforeAll(async () => {
    db = await createTestDb();
  }, 60_000);
  afterAll(() => db?.end());

  it('fills an empty database with every system, then follows the contract', async () => {
    await syncGalaxy(serverWith(2, galaxy({ 1: ALICE, 2: ALICE })).server, db, TEST_GALAXY_MAP);

    const systems = await fetchAllStarSystems(db);
    expect(systems.map((s) => s.system_id)).toEqual([0, 1, 2, 3]);
    expect(systems[1]).toMatchObject({
      owner: ALICE,
      coord_x: 1,
      coord_y: 0,
      resource_type: 'Energy',
      resource_yield: 11,
      defense_rating: 6,
      last_claimed: '1763640000',
      upgrade_level: 0,
    });
    expect(systems[0].owner).toBeNull();
    expect(await fetchPlayerByAddress(db, ALICE)).toMatchObject({ systems_owned: 2 });

    // Alice loses system 1 and upgrades system 2.
    await syncGalaxy(serverWith(2, galaxy({ 2: ALICE }, [2])).server, db, TEST_GALAXY_MAP);

    const after = await fetchAllStarSystems(db);
    expect(after.map((s) => s.owner)).toEqual([null, null, ALICE, null]);
    expect(after[2].upgrade_level).toBe(1);
    expect(await fetchPlayerByAddress(db, ALICE)).toMatchObject({ systems_owned: 1 });

    // A season reset leaves nobody with a system.
    await syncGalaxy(serverWith(2, galaxy({})).server, db, TEST_GALAXY_MAP);
    expect(await fetchPlayerByAddress(db, ALICE)).toMatchObject({ systems_owned: 0 });
  });

  it('asks for at most 200 entries at a time, the most the node allows', async () => {
    const { server, getLedgerEntries } = serverWith(16, []);

    await syncGalaxy(server, db, TEST_GALAXY_MAP);

    // The instance first, then 256 systems in two requests.
    expect(getLedgerEntries.mock.calls.map((keys) => keys.length)).toEqual([1, 200, 56]);
  });

  it('fails clearly when the contract holds no galaxy', async () => {
    const server = { getLedgerEntries: vi.fn().mockResolvedValue({ entries: [] }) };

    await expect(syncGalaxy(server as never, db, TEST_GALAXY_MAP)).rejects.toThrow(
      'No galaxy found in contract',
    );
  });
});
