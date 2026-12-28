import { describe, it, expect, vi } from 'vitest';
import { Keypair, StrKey, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { AllianceClient } from './alliance.js';
import { SorobanEmpiresClient } from './client.js';
import { ValidationError } from './errors.js';
import { decodeInvokeArgs } from './xdr.testutil.js';

const PLAYER = Keypair.random().publicKey();
const GALAXY_MAP = StrKey.encodeContract(Buffer.alloc(32, 6));
const ALLIANCE = StrKey.encodeContract(Buffer.alloc(32, 7));
const sign = vi.fn();

function setup(contractIds: Record<string, string> = { galaxyMap: GALAXY_MAP }) {
  const submitTransaction = vi.fn().mockResolvedValue({
    returnValue: nativeToScVal(12, { type: 'u32' }),
  });
  const simulateReadCall = vi.fn();
  const client = { contractIds, submitTransaction, simulateReadCall };
  const alliances = new AllianceClient(client as unknown as SorobanEmpiresClient);
  return { alliances, submitTransaction, simulateReadCall };
}

/** The raw arguments of the contract call that was submitted. */
function rawArgs(submitTransaction: ReturnType<typeof vi.fn>): xdr.ScVal[] {
  const { operation } = submitTransaction.mock.calls[0][0];
  return operation.body.invokeHostFunctionOp.hostFunction.invokeContract.args;
}

describe('AllianceClient', () => {
  it('returns the ID of the alliance it created', async () => {
    const { alliances, submitTransaction } = setup();

    await expect(alliances.createAlliance(PLAYER, 'Iron Pact', sign)).resolves.toBe(12);

    const { operation, sourceAddress } = submitTransaction.mock.calls[0][0];
    expect(sourceAddress).toBe(PLAYER);
    expect(decodeInvokeArgs(operation)).toEqual([PLAYER, 'Iron Pact']);
  });

  it('sends the alliance ID as a u32 when joining, as the contract declares it', async () => {
    const { alliances, submitTransaction } = setup();

    await alliances.joinAlliance(PLAYER, 3, sign);

    const args = rawArgs(submitTransaction);
    expect(args).toHaveLength(2);
    expect(args[1]).toEqual(nativeToScVal(3, { type: 'u32' }));
  });

  it('sends only the player when leaving', async () => {
    const { alliances, submitTransaction } = setup();

    await alliances.leaveAlliance(PLAYER, sign);

    expect(decodeInvokeArgs(submitTransaction.mock.calls[0][0].operation)).toEqual([PLAYER]);
  });

  it('reads an alliance from galaxy-map, where the contract functions are', async () => {
    const { alliances, simulateReadCall } = setup();
    const alliance = { id: 3, leader: PLAYER, name: 'Iron Pact', members: [PLAYER] };
    simulateReadCall.mockResolvedValue(alliance);

    await expect(alliances.getAlliance(3)).resolves.toEqual(alliance);

    expect(simulateReadCall).toHaveBeenCalledWith(GALAXY_MAP, 'get_alliance', [
      nativeToScVal(3, { type: 'u32' }),
    ]);
  });

  it('uses a separate alliance contract when one is configured', async () => {
    const { alliances, simulateReadCall } = setup({ galaxyMap: GALAXY_MAP, alliance: ALLIANCE });

    await alliances.getAlliance(3);

    expect(simulateReadCall.mock.calls[0][0]).toBe(ALLIANCE);
  });

  it('rejects invalid input before submitting anything', async () => {
    const { alliances, submitTransaction } = setup();

    await expect(alliances.createAlliance(PLAYER, '', sign)).rejects.toThrow(ValidationError);
    await expect(alliances.joinAlliance(PLAYER, -1, sign)).rejects.toThrow(ValidationError);
    await expect(alliances.leaveAlliance('GNOTANADDRESS', sign)).rejects.toThrow(ValidationError);
    expect(submitTransaction).not.toHaveBeenCalled();
  });
});
