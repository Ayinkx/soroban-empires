import { describe, it, expect, vi, afterEach } from 'vitest';
import { Keypair, StrKey, nativeToScVal } from '@stellar/stellar-sdk';
import { SorobanEmpiresClient } from './client.js';
import { ValidationError } from './errors.js';
import { TradeClient } from './trade.js';
import { decodeInvokeArgs } from './xdr.testutil.js';

const PLAYER = Keypair.random().publicKey();
const RESOURCES = StrKey.encodeContract(Buffer.alloc(32, 8));
const BACKEND_URL = 'https://backend.example';
const IN_AN_HOUR = Math.floor(Date.now() / 1000) + 3600;
const sign = vi.fn();

function setup(backendUrl?: string) {
  const submitTransaction = vi.fn().mockResolvedValue({
    returnValue: nativeToScVal(7n, { type: 'u64' }),
  });
  const simulateReadCall = vi.fn();
  const client = { contractIds: { resources: RESOURCES }, submitTransaction, simulateReadCall };
  const trades = new TradeClient(client as unknown as SorobanEmpiresClient, backendUrl);
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  return { trades, submitTransaction, simulateReadCall, fetchMock };
}

afterEach(() => vi.unstubAllGlobals());

describe('createOffer', () => {
  it('signs a contract call even when a backend is configured', async () => {
    const { trades, submitTransaction, fetchMock } = setup(BACKEND_URL);

    const offerId = await trades.createOffer(PLAYER, 'Iron', 40n, 'Energy', 25n, IN_AN_HOUR, sign);

    expect(offerId).toBe(7);
    expect(fetchMock).not.toHaveBeenCalled();
    const call = submitTransaction.mock.calls[0][0];
    expect(call.sign).toBe(sign);
    expect(decodeInvokeArgs(call.operation)).toEqual([
      PLAYER,
      ['Iron'],
      40n,
      ['Energy'],
      25n,
      BigInt(IN_AN_HOUR),
    ]);
  });

  it.each([
    ['a missing expiry', undefined],
    ['a zero expiry', 0],
    ['an expiry in the past', IN_AN_HOUR - 7200],
    ['an expiry in fractions of a second', IN_AN_HOUR + 0.5],
  ])('rejects %s before submitting', async (_case, expiresAt) => {
    const { trades, submitTransaction } = setup();

    const created = trades.createOffer(PLAYER, 'Iron', 1n, 'Energy', 1n, expiresAt as number, sign);

    await expect(created).rejects.toThrow(ValidationError);
    expect(submitTransaction).not.toHaveBeenCalled();
  });

  it('rejects amounts and resources the contract would reject', async () => {
    const { trades, submitTransaction } = setup();

    await expect(
      trades.createOffer(PLAYER, 'Iron', 0n, 'Energy', 1n, IN_AN_HOUR, sign),
    ).rejects.toThrow('must be positive');
    await expect(
      trades.createOffer(PLAYER, 'Iron', 1n, 'Iron', 1n, IN_AN_HOUR, sign),
    ).rejects.toThrow('must differ');
    expect(submitTransaction).not.toHaveBeenCalled();
  });
});

describe('acceptOffer and cancelOffer', () => {
  it('signs a contract call to accept, even when a backend is configured', async () => {
    const { trades, submitTransaction, fetchMock } = setup(BACKEND_URL);

    await trades.acceptOffer(7, PLAYER, sign);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(decodeInvokeArgs(submitTransaction.mock.calls[0][0].operation)).toEqual([PLAYER, 7n]);
  });

  it('signs a contract call to cancel', async () => {
    const { trades, submitTransaction } = setup();

    await trades.cancelOffer(7, PLAYER, sign);

    expect(decodeInvokeArgs(submitTransaction.mock.calls[0][0].operation)).toEqual([PLAYER, 7n]);
  });
});

describe('listOffers', () => {
  const expected = {
    offerId: 7,
    maker: PLAYER,
    offerResource: 'Iron',
    offerAmount: 40n,
    wantResource: 'Energy',
    wantAmount: 25n,
    status: 'open',
    createdAt: 100,
    expiresAt: 200,
  };

  it('reads offers from the contract when there is no backend', async () => {
    const { trades, simulateReadCall } = setup();
    simulateReadCall.mockResolvedValue([
      {
        offer_id: 7n,
        maker: PLAYER,
        offer_resource: ['Iron'],
        offer_amount: 40n,
        want_resource: ['Energy'],
        want_amount: 25n,
        status: ['Open'],
        created_at: 100n,
        expires_at: 200n,
      },
    ]);

    await expect(trades.listOffers()).resolves.toEqual([expected]);
  });

  it('reads the same shape from the backend', async () => {
    const { trades, fetchMock } = setup(BACKEND_URL);
    const trade = {
      offer_id: '7',
      maker: PLAYER,
      offer_resource: 'Iron',
      offer_amount: '40',
      want_resource: 'Energy',
      want_amount: '25',
      status: 'open',
      created_at: 100,
      expires_at: 200,
    };
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ trades: [trade] }) });

    await expect(trades.listOffers(5, 10)).resolves.toEqual([expected]);
    expect(fetchMock).toHaveBeenCalledWith(`${BACKEND_URL}/trades?limit=5&offset=10`);
  });

  it("asks the backend for one player's offers", async () => {
    const { trades, fetchMock } = setup(BACKEND_URL);
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ trades: [] }) });

    await expect(trades.listOffersByMaker(PLAYER)).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledWith(`${BACKEND_URL}/trades?maker=${PLAYER}`);
  });

  it("needs a backend to list one player's offers", async () => {
    await expect(setup().trades.listOffersByMaker(PLAYER)).rejects.toThrow('needs a backend URL');
  });

  it('reports a failed backend request', async () => {
    const { trades, fetchMock } = setup(BACKEND_URL);
    fetchMock.mockResolvedValue({ ok: false, status: 503 });

    await expect(trades.listOffers()).rejects.toThrow('Failed to fetch trades: 503');
  });
});
