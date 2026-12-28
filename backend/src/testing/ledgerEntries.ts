import { Address, StrKey, xdr } from '@stellar/stellar-sdk';

/** A contract enum variant such as `DataKey::System(3)`. */
export function variant(name: string, ...values: xdr.ScVal[]): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...values]);
}

function contractData(contractId: string, key: xdr.ScVal, val: xdr.ScVal): xdr.LedgerEntryData {
  return xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Address(contractId).toScAddress(),
      key,
      durability: xdr.ContractDataDurability.persistent,
      val,
    }),
  );
}

/** The galaxy-map contract instance, whose storage holds the grid size. */
export function galaxyInstanceEntry(contractId: string, gridSize: number): xdr.LedgerEntryData {
  const storage = [
    new xdr.ScMapEntry({ key: variant('Paused'), val: xdr.ScVal.scvBool(false) }),
    new xdr.ScMapEntry({ key: variant('GridSize'), val: xdr.ScVal.scvU32(gridSize) }),
  ];
  const executable = xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32));
  return contractData(
    contractId,
    xdr.ScVal.scvLedgerKeyContractInstance(),
    xdr.ScVal.scvContractInstance(new xdr.ScContractInstance({ executable, storage })),
  );
}

/** One stored star system, with the stats `initialize` gives it. */
export function starSystemEntry(
  contractId: string,
  systemId: number,
  { owner = null as string | null, upgradeLevel = 0, gridSize = 3 } = {},
): xdr.LedgerEntryData {
  const fields: [string, xdr.ScVal][] = [
    ['coord_x', xdr.ScVal.scvU32(systemId % gridSize)],
    ['coord_y', xdr.ScVal.scvU32(Math.floor(systemId / gridSize))],
    ['defense_rating', xdr.ScVal.scvU32(5 + systemId)],
    ['last_claimed', xdr.ScVal.scvU64(BigInt(owner ? 1_763_640_000 : 0))],
    ['owner', owner ? new Address(owner).toScVal() : xdr.ScVal.scvVoid()],
    ['resource_type', variant(['Iron', 'Energy', 'Plasma'][systemId % 3])],
    ['resource_yield', xdr.ScVal.scvU32(10 + systemId)],
    ['upgrade_level', xdr.ScVal.scvU32(upgradeLevel)],
  ];
  return contractData(
    contractId,
    variant('System', xdr.ScVal.scvU32(systemId)),
    xdr.ScVal.scvMap(
      fields.map(([name, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val })),
    ),
  );
}

/** Any valid contract address, for tests. */
export const TEST_GALAXY_MAP = StrKey.encodeContract(Buffer.alloc(32, 7));
