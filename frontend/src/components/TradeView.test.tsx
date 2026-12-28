import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { TradeOffer } from '@soroban-empires/sdk';
import { TradeView } from './TradeView';

const PASSPHRASE = 'Test SDF Network ; September 2015';
const ME = 'GME';
const NOW = Math.floor(Date.now() / 1000);

const trades = vi.hoisted(() => ({
  listOffers: vi.fn(),
  listOffersByMaker: vi.fn(),
  createOffer: vi.fn(),
  acceptOffer: vi.fn(),
  cancelOffer: vi.fn(),
}));

vi.mock('@soroban-empires/sdk', () => ({
  TradeClient: class {
    constructor() {
      return trades;
    }
  },
}));
vi.mock('../lib/sorobanEmpiresClient', () => ({
  getSorobanEmpiresClient: () => ({ networkPassphrase: PASSPHRASE }),
}));

function offer(overrides: Partial<TradeOffer>): TradeOffer {
  return {
    offerId: 1,
    maker: 'GOTHER',
    offerResource: 'Iron',
    offerAmount: 40n,
    wantResource: 'Energy',
    wantAmount: 25n,
    status: 'open',
    createdAt: NOW - 60,
    expiresAt: NOW + 3600,
    ...overrides,
  };
}

async function renderTrades() {
  const signTransaction = vi.fn().mockResolvedValue('signed-xdr');
  const onBalancesChanged = vi.fn();
  render(
    <TradeView
      walletAddress={ME}
      backendUrl="https://backend.example"
      signTransaction={signTransaction}
      onBalancesChanged={onBalancesChanged}
    />,
  );
  await screen.findByRole('list', { name: 'Open trade offers' });
  return { signTransaction, onBalancesChanged };
}

function fillForm(offered: string, wanted: string) {
  const [offerAmount, wantAmount] = screen.getAllByLabelText('Amount');
  fireEvent.change(offerAmount, { target: { value: offered } });
  fireEvent.change(wantAmount, { target: { value: wanted } });
  fireEvent.submit(screen.getByRole('form', { name: 'Create trade offer' }));
}

beforeEach(() => {
  vi.resetAllMocks();
  trades.listOffers.mockResolvedValue([]);
  trades.listOffersByMaker.mockResolvedValue([]);
});

describe('TradeView', () => {
  it("accepts another player's offer with the wallet's signature", async () => {
    trades.listOffers.mockResolvedValue([offer({ offerId: 7 })]);
    // Sign the way the real client does, to prove the wallet is asked.
    trades.acceptOffer.mockImplementation((_id, _taker, sign) => sign('unsigned-xdr'));
    const { signTransaction, onBalancesChanged } = await renderTrades();

    fireEvent.click(screen.getByRole('button', { name: 'Accept offer #7' }));

    await waitFor(() => expect(onBalancesChanged).toHaveBeenCalled());
    expect(trades.acceptOffer).toHaveBeenCalledWith(7, ME, expect.any(Function));
    expect(signTransaction).toHaveBeenCalledWith(
      'unsigned-xdr',
      PASSPHRASE,
      'Accept Trade Offer #7',
    );
    expect(screen.queryByRole('button', { name: 'Accept offer #7' })).toBeNull();
  });

  it('keeps the offer and shows the error when the wallet refuses to sign', async () => {
    trades.listOffers.mockResolvedValue([offer({ offerId: 7 })]);
    trades.acceptOffer.mockRejectedValue(new Error('User declined'));
    const { onBalancesChanged } = await renderTrades();

    fireEvent.click(screen.getByRole('button', { name: 'Accept offer #7' }));

    expect((await screen.findByRole('alert')).textContent).toBe('User declined');
    expect(screen.getByRole('button', { name: 'Accept offer #7' })).toBeTruthy();
    expect(onBalancesChanged).not.toHaveBeenCalled();
  });

  it('lists my offers separately and refunds an expired one', async () => {
    const mine = offer({ offerId: 3, maker: ME, expiresAt: NOW - 1 });
    trades.listOffers.mockResolvedValue([offer({ offerId: 4, maker: ME })]);
    trades.listOffersByMaker.mockResolvedValue([mine]);
    trades.cancelOffer.mockResolvedValue(undefined);
    const { onBalancesChanged } = await renderTrades();
    const myList = screen.getByRole('list', { name: 'Your trade offers' });
    expect(within(myList).getByText(/Expired/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Accept/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel offer #3 and refund it' }));

    await waitFor(() => expect(onBalancesChanged).toHaveBeenCalled());
    expect(trades.cancelOffer).toHaveBeenCalledWith(3, ME, expect.any(Function));
    expect(screen.queryByRole('list', { name: 'Your trade offers' })).toBeNull();
  });

  it('creates an offer that expires after the chosen time', async () => {
    trades.createOffer.mockResolvedValue(9);
    const { onBalancesChanged } = await renderTrades();
    fireEvent.change(screen.getByLabelText('Expires after'), { target: { value: '3600' } });

    fillForm('40', '25');

    await screen.findByRole('button', { name: 'Cancel offer #9 and refund it' });
    const [maker, offered, amount, wanted, price, expiresAt] = trades.createOffer.mock.calls[0];
    expect([maker, offered, amount, wanted, price]).toEqual([ME, 'Iron', 40n, 'Energy', 25n]);
    expect(expiresAt - NOW).toBeGreaterThanOrEqual(3600);
    expect(expiresAt - NOW).toBeLessThan(3660);
    expect(onBalancesChanged).toHaveBeenCalled();
  });

  it.each([
    ['0', '25'],
    ['1.5', '25'],
    ['40', ''],
  ])('rejects amounts of "%s" and "%s" without asking the wallet', async (offered, wanted) => {
    await renderTrades();

    fillForm(offered, wanted);

    expect(screen.getByRole('alert').textContent).toContain('whole numbers');
    expect(trades.createOffer).not.toHaveBeenCalled();
  });

  it('rejects an offer of a resource for itself', async () => {
    await renderTrades();
    fireEvent.change(screen.getByLabelText('You want'), { target: { value: 'Iron' } });

    fillForm('40', '25');

    expect(screen.getByRole('alert').textContent).toBe('Choose two different resources.');
    expect(trades.createOffer).not.toHaveBeenCalled();
  });

  it('shows why the offers could not be loaded', async () => {
    trades.listOffers.mockRejectedValue(new Error('Failed to fetch trades: 503'));
    render(
      <TradeView
        walletAddress={ME}
        backendUrl="https://backend.example"
        signTransaction={vi.fn()}
        onBalancesChanged={vi.fn()}
      />,
    );

    expect(await screen.findByText('Failed to fetch trades: 503')).toBeTruthy();
  });
});
