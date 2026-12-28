import { Contract, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk';
import { SorobanEmpiresClient, TransactionSigner } from './client.js';
import { ValidationError, validateNonNegativeInteger, validateStellarAddress } from './errors.js';
import { ResourceType, parseResourceType } from './resourceType.js';

export interface TradeOffer {
  offerId: number;
  maker: string;
  offerResource: ResourceType;
  offerAmount: bigint;
  wantResource: ResourceType;
  wantAmount: bigint;
  status: 'open' | 'accepted' | 'cancelled';
  /** Unix seconds. */
  createdAt: number;
  /** Unix seconds. */
  expiresAt: number;
}

interface RawTradeOffer {
  offer_id: bigint | number | string;
  maker: string;
  offer_resource: string[] | string;
  offer_amount: bigint | number | string;
  want_resource: string[] | string;
  want_amount: bigint | number | string;
  status: string[] | string;
  created_at: bigint | number | string;
  expires_at: bigint | number | string;
}

/**
 * SDK client for escrowed trade offers in the resources contract.
 *
 * Every change to an offer is a contract call signed by the player. The backend
 * URL is optional and only makes listing offers faster.
 */
export class TradeClient {
  constructor(
    private readonly client: SorobanEmpiresClient,
    private readonly backendUrl?: string,
  ) {}

  /** Lists non-expired open offers using offset pagination. */
  async listOffers(limit = 20, offset = 0): Promise<TradeOffer[]> {
    if (this.backendUrl) {
      return this.fetchOffers(`limit=${limit}&offset=${offset}`);
    }
    const raw = (await this.client.simulateReadCall(
      this.client.contractIds.resources,
      'get_open_trade_offers',
      [nativeToScVal(offset, { type: 'u32' }), nativeToScVal(limit, { type: 'u32' })],
    )) as RawTradeOffer[];
    return raw.map(toTradeOffer);
  }

  /**
   * Lists one player's open offers, expired ones included, so they can be
   * cancelled for a refund. Needs a backend: the contract cannot search by maker.
   */
  async listOffersByMaker(maker: string): Promise<TradeOffer[]> {
    validateStellarAddress(maker);
    if (!this.backendUrl) {
      throw new Error('listOffersByMaker needs a backend URL');
    }
    return this.fetchOffers(`maker=${maker}`);
  }

  /**
   * Creates an offer and moves the offered amount into the contract's escrow.
   *
   * @param expiresAt - When the offer expires, in Unix seconds. Must be in the
   *   future: the contract rejects any other value.
   * @returns The on-chain ID of the new offer.
   * @throws {ValidationError} If an argument would be rejected by the contract.
   */
  async createOffer(
    maker: string,
    offerResource: ResourceType,
    offerAmount: bigint,
    wantResource: ResourceType,
    wantAmount: bigint,
    expiresAt: number,
    sign: TransactionSigner,
  ): Promise<number> {
    validateStellarAddress(maker);
    if (offerAmount <= 0n || wantAmount <= 0n) {
      throw new ValidationError('Trade amounts must be positive');
    }
    if (offerResource === wantResource) {
      throw new ValidationError('Trade resources must differ');
    }
    if (!Number.isInteger(expiresAt) || expiresAt <= Date.now() / 1000) {
      throw new ValidationError('expiresAt must be a future time in whole Unix seconds');
    }
    const result = await this.submit(
      maker,
      'create_trade_offer',
      [
        nativeToScVal(maker, { type: 'address' }),
        resourceTypeToScVal(offerResource),
        nativeToScVal(offerAmount, { type: 'i128' }),
        resourceTypeToScVal(wantResource),
        nativeToScVal(wantAmount, { type: 'i128' }),
        nativeToScVal(BigInt(expiresAt), { type: 'u64' }),
      ],
      sign,
    );
    return Number(scValToNative(result.returnValue!));
  }

  /** Accepts an offer, swapping both resources in one transaction. */
  async acceptOffer(offerId: number, taker: string, sign: TransactionSigner): Promise<void> {
    validateNonNegativeInteger(offerId, 'offerId');
    validateStellarAddress(taker);
    await this.submit(
      taker,
      'accept_trade_offer',
      [nativeToScVal(taker, { type: 'address' }), nativeToScVal(BigInt(offerId), { type: 'u64' })],
      sign,
    );
  }

  /** Cancels an open offer and returns its escrow to the maker. */
  async cancelOffer(offerId: number, maker: string, sign: TransactionSigner): Promise<void> {
    await this.submit(
      maker,
      'cancel_trade_offer',
      [nativeToScVal(maker, { type: 'address' }), nativeToScVal(BigInt(offerId), { type: 'u64' })],
      sign,
    );
  }

  private async fetchOffers(query: string): Promise<TradeOffer[]> {
    const res = await fetch(`${this.backendUrl}/trades?${query}`);
    if (!res.ok) throw new Error(`Failed to fetch trades: ${res.status}`);
    const { trades } = (await res.json()) as { trades: RawTradeOffer[] };
    return trades.map(toTradeOffer);
  }

  private submit(
    sourceAddress: string,
    method: string,
    args: xdr.ScVal[],
    sign: TransactionSigner,
  ) {
    return this.client.submitTransaction({
      sourceAddress,
      operation: new Contract(this.client.contractIds.resources).call(method, ...args),
      sign,
    });
  }
}

function resourceTypeToScVal(resource: ResourceType): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(resource)]);
}

function toTradeOffer(raw: RawTradeOffer): TradeOffer {
  return {
    offerId: Number(raw.offer_id),
    maker: raw.maker,
    offerResource: parseResourceType(raw.offer_resource),
    offerAmount: BigInt(raw.offer_amount),
    wantResource: parseResourceType(raw.want_resource),
    wantAmount: BigInt(raw.want_amount),
    status: parseStatus(raw.status),
    createdAt: Number(raw.created_at),
    expiresAt: Number(raw.expires_at),
  };
}

function parseStatus(value: string[] | string): TradeOffer['status'] {
  const status = Array.isArray(value) ? value[0] : value;
  const lower = status?.toLowerCase();
  if (lower === 'open') return 'open';
  if (lower === 'accepted') return 'accepted';
  if (lower === 'cancelled') return 'cancelled';
  throw new Error(`Unknown trade status returned: ${status}`);
}
