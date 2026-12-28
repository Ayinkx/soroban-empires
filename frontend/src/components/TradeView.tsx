import React, { useCallback, useEffect, useState } from 'react';
import { TradeClient, TradeOffer, TradeResourceType } from '@soroban-empires/sdk';
import { getSorobanEmpiresClient } from '../lib/sorobanEmpiresClient';
import { truncateAddress } from '../lib/format';
import { LoadingIndicator } from './LoadingIndicator';

// ── Styles ────────────────────────────────────────────────────────────────────

const styles: Record<string, React.CSSProperties> = {
  section: { marginTop: '2rem' },
  title: { fontSize: '1rem', fontWeight: 700, marginBottom: '1rem', color: 'var(--text)' },
  offerList: {
    listStyle: 'none',
    padding: 0,
    margin: '0 0 1.5rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
  },
  offerItem: {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    padding: '0.75rem 1rem',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '1rem',
    flexWrap: 'wrap',
  },
  offerText: { fontSize: '0.9rem', color: 'var(--text)' },
  offerMeta: { fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.2rem' },
  acceptBtn: {
    background: 'var(--accent)',
    color: '#080b14',
    border: 'none',
    borderRadius: '6px',
    padding: '0.45rem 1rem',
    fontSize: '0.85rem',
    fontWeight: 700,
    cursor: 'pointer',
    flexShrink: 0,
  },
  disabledBtn: { opacity: 0.5, cursor: 'not-allowed' },
  form: {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: '10px',
    padding: '1.25rem',
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '0.75rem',
  },
  formRow: { display: 'flex', flexDirection: 'column', gap: '0.3rem' },
  label: { fontSize: '0.8rem', color: 'var(--text-muted)' },
  input: {
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: '6px',
    padding: '0.5rem 0.75rem',
    color: 'var(--text)',
    fontSize: '0.9rem',
    fontFamily: 'inherit',
    width: '100%',
    boxSizing: 'border-box' as const,
  },
  select: {
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    borderRadius: '6px',
    padding: '0.5rem 0.75rem',
    color: 'var(--text)',
    fontSize: '0.9rem',
    fontFamily: 'inherit',
    width: '100%',
    boxSizing: 'border-box' as const,
    cursor: 'pointer',
  },
  submitRow: { gridColumn: '1 / -1' },
  submitBtn: {
    background: 'var(--accent)',
    color: '#080b14',
    border: 'none',
    borderRadius: '6px',
    padding: '0.6rem 1.5rem',
    fontSize: '0.9rem',
    fontWeight: 700,
    cursor: 'pointer',
    width: '100%',
  },
  error: { color: 'var(--red)', fontSize: '0.85rem', gridColumn: '1 / -1' },
  textMuted: { color: 'var(--text-muted)', fontSize: '0.9rem' },
};

// ── Props ─────────────────────────────────────────────────────────────────────

export interface TradeViewProps {
  walletAddress: string;
  backendUrl: string;
  /** Asks the wallet to sign; `action` is the description shown to the player. */
  signTransaction: (xdr: string, networkPassphrase: string, action: string) => Promise<string>;
  /** Called after a trade changed the player's resource balances. */
  onBalancesChanged: () => void;
}

const RESOURCE_OPTIONS: TradeResourceType[] = ['Iron', 'Energy', 'Plasma'];

const HOUR_SECONDS = 3600;
const EXPIRY_OPTIONS = [
  { label: '1 hour', seconds: HOUR_SECONDS },
  { label: '1 day', seconds: 24 * HOUR_SECONDS },
  { label: '7 days', seconds: 7 * 24 * HOUR_SECONDS },
];

const nowInSeconds = () => Math.floor(Date.now() / 1000);

/** Returns a positive whole amount, or null when the text is not one. */
function parseAmount(text: string): bigint | null {
  if (!/^\d+$/.test(text)) return null;
  const amount = BigInt(text);
  return amount > 0n ? amount : null;
}

// ── Component ─────────────────────────────────────────────────────────────────

/**
 * Trading screen for the escrow in the resources contract. Creating, accepting
 * and cancelling an offer are contract calls the player signs; the backend only
 * lists offers.
 */
export function TradeView({
  walletAddress,
  backendUrl,
  signTransaction,
  onBalancesChanged,
}: TradeViewProps) {
  const [offers, setOffers] = useState<TradeOffer[]>([]);
  const [myOffers, setMyOffers] = useState<TradeOffer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [offerError, setOfferError] = useState<string | null>(null);

  // Create-offer form state
  const [offerResource, setOfferResource] = useState<TradeResourceType>('Iron');
  const [offerAmount, setOfferAmount] = useState('');
  const [wantResource, setWantResource] = useState<TradeResourceType>('Energy');
  const [wantAmount, setWantAmount] = useState('');
  const [expirySeconds, setExpirySeconds] = useState(EXPIRY_OPTIONS[1].seconds);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const makeClient = useCallback(
    () => new TradeClient(getSorobanEmpiresClient(), backendUrl),
    [backendUrl],
  );

  const signAs = useCallback(
    (action: string) => (xdr: string) =>
      signTransaction(xdr, getSorobanEmpiresClient().networkPassphrase, action),
    [signTransaction],
  );

  const loadOffers = useCallback(async () => {
    setIsLoading(true);
    setListError(null);
    try {
      const client = makeClient();
      const [open, mine] = await Promise.all([
        client.listOffers(),
        client.listOffersByMaker(walletAddress),
      ]);
      setOffers(open.filter((offer) => offer.maker !== walletAddress));
      setMyOffers(mine);
    } catch (err) {
      setListError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  }, [makeClient, walletAddress]);

  useEffect(() => {
    loadOffers();
  }, [loadOffers]);

  /**
   * Runs a signed change to one offer. The indexer needs a moment to see the
   * change, so the offer is removed here instead of being fetched again.
   */
  const changeOffer = useCallback(
    async (offerId: number, change: () => Promise<void>) => {
      setPendingId(offerId);
      setOfferError(null);
      try {
        await change();
        const isOther = (offer: TradeOffer) => offer.offerId !== offerId;
        setOffers((current) => current.filter(isOther));
        setMyOffers((current) => current.filter(isOther));
        onBalancesChanged();
      } catch (err) {
        setOfferError(err instanceof Error ? err.message : String(err));
      } finally {
        setPendingId(null);
      }
    },
    [onBalancesChanged],
  );

  const handleAccept = (offerId: number) =>
    changeOffer(offerId, () =>
      makeClient().acceptOffer(offerId, walletAddress, signAs(`Accept Trade Offer #${offerId}`)),
    );

  const handleCancel = (offerId: number) =>
    changeOffer(offerId, () =>
      makeClient().cancelOffer(offerId, walletAddress, signAs(`Cancel Trade Offer #${offerId}`)),
    );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    const offered = parseAmount(offerAmount);
    const wanted = parseAmount(wantAmount);
    if (offered === null || wanted === null) {
      setCreateError('Amounts must be whole numbers greater than zero.');
      return;
    }
    if (offerResource === wantResource) {
      setCreateError('Choose two different resources.');
      return;
    }
    setCreating(true);
    try {
      const createdAt = nowInSeconds();
      const expiresAt = createdAt + expirySeconds;
      const offerId = await makeClient().createOffer(
        walletAddress,
        offerResource,
        offered,
        wantResource,
        wanted,
        expiresAt,
        signAs(`Offer ${offered} ${offerResource} for ${wanted} ${wantResource}`),
      );
      const created: TradeOffer = {
        offerId,
        maker: walletAddress,
        offerResource,
        offerAmount: offered,
        wantResource,
        wantAmount: wanted,
        status: 'open',
        createdAt,
        expiresAt,
      };
      setMyOffers((current) => [created, ...current]);
      setOfferAmount('');
      setWantAmount('');
      onBalancesChanged();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div style={styles.section}>
      {/* Open offers */}
      <h3 style={styles.title}>Open Trade Offers</h3>
      {isLoading && <LoadingIndicator label="Loading offers…" />}
      {listError && <p style={styles.textMuted}>{listError}</p>}
      {!isLoading && !listError && (
        <ul style={styles.offerList} aria-label="Open trade offers">
          {offers.length === 0 && (
            <li>
              <p style={styles.textMuted}>No open offers from other players.</p>
            </li>
          )}
          {offers.map((offer) => (
            <OfferRow
              key={offer.offerId}
              offer={offer}
              action={pendingId === offer.offerId ? 'Accepting…' : 'Accept'}
              actionLabel={`Accept offer #${offer.offerId}`}
              disabled={pendingId !== null}
              onAction={handleAccept}
            />
          ))}
        </ul>
      )}

      {myOffers.length > 0 && (
        <>
          <h3 style={styles.title}>Your Offers</h3>
          <ul style={styles.offerList} aria-label="Your trade offers">
            {myOffers.map((offer) => (
              <OfferRow
                key={offer.offerId}
                offer={offer}
                action={pendingId === offer.offerId ? 'Cancelling…' : 'Cancel and refund'}
                actionLabel={`Cancel offer #${offer.offerId} and refund it`}
                disabled={pendingId !== null}
                onAction={handleCancel}
              />
            ))}
          </ul>
        </>
      )}
      {offerError && (
        <p role="alert" style={styles.error}>
          {offerError}
        </p>
      )}

      {/* Create offer form */}
      <h3 style={styles.title}>Create a New Offer</h3>
      <form style={styles.form} onSubmit={handleCreate} aria-label="Create trade offer">
        <div style={styles.formRow}>
          <label style={styles.label} htmlFor="offer-resource">
            You offer
          </label>
          <select
            id="offer-resource"
            style={styles.select}
            value={offerResource}
            onChange={(e) => setOfferResource(e.target.value as TradeResourceType)}
          >
            {RESOURCE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <div style={styles.formRow}>
          <label style={styles.label} htmlFor="offer-amount">
            Amount
          </label>
          <input
            id="offer-amount"
            style={styles.input}
            type="number"
            min="1"
            value={offerAmount}
            onChange={(e) => setOfferAmount(e.target.value)}
            placeholder="e.g. 100"
            required
          />
        </div>
        <div style={styles.formRow}>
          <label style={styles.label} htmlFor="want-resource">
            You want
          </label>
          <select
            id="want-resource"
            style={styles.select}
            value={wantResource}
            onChange={(e) => setWantResource(e.target.value as TradeResourceType)}
          >
            {RESOURCE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <div style={styles.formRow}>
          <label style={styles.label} htmlFor="want-amount">
            Amount
          </label>
          <input
            id="want-amount"
            style={styles.input}
            type="number"
            min="1"
            value={wantAmount}
            onChange={(e) => setWantAmount(e.target.value)}
            placeholder="e.g. 50"
            required
          />
        </div>
        <div style={styles.formRow}>
          <label style={styles.label} htmlFor="offer-expiry">
            Expires after
          </label>
          <select
            id="offer-expiry"
            style={styles.select}
            value={expirySeconds}
            onChange={(e) => setExpirySeconds(Number(e.target.value))}
          >
            {EXPIRY_OPTIONS.map(({ label, seconds }) => (
              <option key={seconds} value={seconds}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <p style={{ ...styles.offerMeta, gridColumn: '1 / -1' }}>
          The contract holds the amount you offer until someone accepts. Cancel the offer to get it
          back, even after it expires.
        </p>
        {createError && (
          <p role="alert" style={styles.error}>
            {createError}
          </p>
        )}
        <div style={styles.submitRow}>
          <button type="submit" style={styles.submitBtn} disabled={creating}>
            {creating ? 'Creating…' : 'Post Offer'}
          </button>
        </div>
      </form>
    </div>
  );
}

// ── OfferRow ──────────────────────────────────────────────────────────────────

interface OfferRowProps {
  offer: TradeOffer;
  action: string;
  actionLabel: string;
  disabled: boolean;
  onAction: (offerId: number) => void;
}

function OfferRow({ offer, action, actionLabel, disabled, onAction }: OfferRowProps) {
  const isExpired = offer.expiresAt <= nowInSeconds();
  return (
    <li style={styles.offerItem}>
      <div>
        <div style={styles.offerText}>
          <strong>
            {offer.offerAmount.toString()} {offer.offerResource}
          </strong>
          {' → '}
          <strong>
            {offer.wantAmount.toString()} {offer.wantResource}
          </strong>
        </div>
        <div style={styles.offerMeta}>
          By {truncateAddress(offer.maker)} · #{offer.offerId} ·{' '}
          {isExpired ? 'Expired' : `Expires ${new Date(offer.expiresAt * 1000).toLocaleString()}`}
        </div>
      </div>
      <button
        type="button"
        style={{ ...styles.acceptBtn, ...(disabled ? styles.disabledBtn : {}) }}
        disabled={disabled}
        onClick={() => onAction(offer.offerId)}
        aria-label={actionLabel}
      >
        {action}
      </button>
    </li>
  );
}
