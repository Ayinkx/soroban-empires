import { Address, Contract, rpc, scValToNative, xdr } from '@stellar/stellar-sdk';
import { Pool } from 'pg';
import { saveGalaxy, StoredStarSystem } from '../db/queries';
import { unwrapEnum } from './processor';

/** Soroban RPC returns at most this many ledger entries per request. */
const MAX_ENTRIES_PER_REQUEST = 200;

/** A `StarSystem` struct as `scValToNative` decodes it. */
interface RawStarSystem {
  owner: string | null;
  coord_x: number;
  coord_y: number;
  resource_type: string[];
  resource_yield: number;
  defense_rating: number;
  last_claimed: bigint;
  /** Missing in deployments that are older than system upgrades. */
  upgrade_level?: number;
}

/**
 * Copies every star system from the galaxy-map contract into the database.
 *
 * Events alone cannot do this: creating the galaxy emits none, and events older
 * than the RPC node's retention window are gone.
 */
export async function syncGalaxy(server: rpc.Server, db: Pool, galaxyMapId: string): Promise<void> {
  const gridSize = await readGridSize(server, galaxyMapId);
  const systemIds = Array.from({ length: gridSize * gridSize }, (_, id) => id);
  const systems: StoredStarSystem[] = [];

  for (let start = 0; start < systemIds.length; start += MAX_ENTRIES_PER_REQUEST) {
    const batch = systemIds.slice(start, start + MAX_ENTRIES_PER_REQUEST);
    const { entries } = await server.getLedgerEntries(
      ...batch.map((id) => systemLedgerKey(galaxyMapId, id)),
    );
    systems.push(...entries.map(toStoredSystem));
  }

  await saveGalaxy(db, systems);
}

/** Reads the grid size from the contract's instance storage. */
async function readGridSize(server: rpc.Server, galaxyMapId: string): Promise<number> {
  const { entries } = await server.getLedgerEntries(new Contract(galaxyMapId).getFootprint());
  const instance = entries.length > 0 ? contractDataOf(entries[0]).val : null;
  const storage = instance?.type === 'scvContractInstance' ? instance.instance.storage : null;
  const entry = storage?.find(({ key }) => unwrapEnum(scValToNative(key)) === 'GridSize');
  if (!entry) {
    throw new Error(`No galaxy found in contract ${galaxyMapId}`);
  }
  return scValToNative(entry.val);
}

/** The storage key `DataKey::System(id)` of the galaxy-map contract. */
function systemLedgerKey(galaxyMapId: string, systemId: number): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(galaxyMapId).toScAddress(),
      key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('System'), xdr.ScVal.scvU32(systemId)]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
}

function contractDataOf({ val }: rpc.Api.LedgerEntryResult): xdr.ContractDataEntry {
  if (val.type !== 'contractData') {
    throw new Error(`Expected a contract data entry, got ${val.type}`);
  }
  return val.contractData;
}

function toStoredSystem(entry: rpc.Api.LedgerEntryResult): StoredStarSystem {
  const { key, val } = contractDataOf(entry);
  const [, systemId] = scValToNative(key) as [string, number];
  const raw = scValToNative(val) as RawStarSystem;
  return {
    system_id: systemId,
    owner: raw.owner,
    coord_x: raw.coord_x,
    coord_y: raw.coord_y,
    resource_type: unwrapEnum(raw.resource_type),
    resource_yield: raw.resource_yield,
    defense_rating: raw.defense_rating,
    last_claimed: Number(raw.last_claimed),
    upgrade_level: raw.upgrade_level ?? 0,
  };
}
