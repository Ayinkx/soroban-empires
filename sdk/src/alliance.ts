import { Contract, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk';
import { SorobanEmpiresClient, TransactionSigner } from './client.js';
import { ValidationError, validateNonNegativeInteger, validateStellarAddress } from './errors.js';

export interface Alliance {
  id: number;
  leader: string;
  name: string;
  members: string[];
}

/**
 * SDK client for player alliances.
 *
 * Alliances are part of the `galaxy-map` contract, so that is the contract
 * called unless a separate `alliance` contract ID is configured.
 */
export class AllianceClient {
  constructor(private readonly client: SorobanEmpiresClient) {}

  /**
   * Creates an alliance led by the player, who becomes its first member.
   *
   * @param allianceName - 1 to 64 bytes in UTF-8. The contract rejects any other length.
   * @returns The ID of the new alliance.
   */
  async createAlliance(
    playerAddress: string,
    allianceName: string,
    sign: TransactionSigner,
  ): Promise<number> {
    if (!allianceName) {
      throw new ValidationError('allianceName must be a non-empty string');
    }
    const result = await this.submit(playerAddress, 'create_alliance', sign, [
      nativeToScVal(allianceName, { type: 'string' }),
    ]);
    return Number(scValToNative(result.returnValue!));
  }

  /** Adds the player to an existing alliance. */
  async joinAlliance(
    playerAddress: string,
    allianceId: number,
    sign: TransactionSigner,
  ): Promise<void> {
    validateNonNegativeInteger(allianceId, 'allianceId');
    await this.submit(playerAddress, 'join_alliance', sign, [
      nativeToScVal(allianceId, { type: 'u32' }),
    ]);
  }

  /** Removes the player from the alliance they are in. */
  async leaveAlliance(playerAddress: string, sign: TransactionSigner): Promise<void> {
    await this.submit(playerAddress, 'leave_alliance', sign);
  }

  /** Fetches an alliance by ID. Throws if it does not exist. */
  async getAlliance(allianceId: number): Promise<Alliance> {
    validateNonNegativeInteger(allianceId, 'allianceId');
    return this.client.simulateReadCall(this.contractId, 'get_alliance', [
      nativeToScVal(allianceId, { type: 'u32' }),
    ]);
  }

  private get contractId(): string {
    return this.client.contractIds.alliance ?? this.client.contractIds.galaxyMap;
  }

  /** Every alliance write takes the player as its first argument and signer. */
  private submit(
    playerAddress: string,
    method: string,
    sign: TransactionSigner,
    extraArgs: xdr.ScVal[] = [],
  ) {
    validateStellarAddress(playerAddress);
    return this.client.submitTransaction({
      sourceAddress: playerAddress,
      operation: new Contract(this.contractId).call(
        method,
        nativeToScVal(playerAddress, { type: 'address' }),
        ...extraArgs,
      ),
      sign,
    });
  }
}
