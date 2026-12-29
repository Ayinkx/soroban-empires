import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// ── useStellar mock ───────────────────────────────────────────────────────────

const mockConnectWallet = vi.fn().mockResolvedValue(undefined);
const mockSignTransaction = vi.fn().mockResolvedValue('SIGNED');

const stellarState = {
  walletAddress: null as string | null,
  isConnected: false,
  error: null as string | null,
  connectWallet: mockConnectWallet,
  signTransaction: mockSignTransaction,
};

vi.mock('./hooks/useStellar', () => ({
  useStellar: vi.fn(() => stellarState),
}));

// ── GameView mock — keeps App tests focused on landing + wallet wiring ─────────

vi.mock('./components/GameView', () => ({
  GameView: ({ walletAddress }: { walletAddress: string }) => (
    <div data-testid="game-view" data-wallet={walletAddress} />
  ),
}));

// ── OnboardingModal mock — covered by OnboardingModal.test.tsx ────────────────

vi.mock('./components/OnboardingModal', () => ({
  OnboardingModal: () => <div data-testid="onboarding" />,
}));

// ── useLeaderboard mock — leaderboard tab tests don't need a real fetch ─────────

vi.mock('./hooks/useLeaderboard', () => ({
  useLeaderboard: vi.fn(() => ({
    players: [{ address: 'GTOPPLAYER', systemsOwned: 9, battlesWon: 4, battlesLost: 0 }],
    alliancePlayers: [],
    isLoading: false,
    error: null,
  })),
}));

// ── useRecentlyActivePlayers mock — the widget's own tests cover fetching ─────

vi.mock('./hooks/useRecentlyActivePlayers', () => ({
  useRecentlyActivePlayers: vi.fn(() => ({
    players: [
      { address: 'GRECENTPLAYER', systemsOwned: 2, lastActive: '2026-11-20T11:55:00.000Z' },
    ],
    isLoading: false,
    error: null,
  })),
}));

// ── Component under test ──────────────────────────────────────────────────────

import App from './App';
import { useRecentlyActivePlayers } from './hooks/useRecentlyActivePlayers';
import { useStellar } from './hooks/useStellar';

beforeEach(() => {
  vi.clearAllMocks();
  stellarState.walletAddress = null;
  stellarState.isConnected = false;
  stellarState.error = null;
  mockConnectWallet.mockResolvedValue(undefined);
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('App — landing page', () => {
  it('renders the hero heading on first load', () => {
    render(<App />);

    expect(screen.getByText(/conquer the galaxy/i)).toBeInTheDocument();
  });

  it('renders the Connect Freighter button when no wallet is connected', () => {
    render(<App />);

    expect(screen.getByRole('button', { name: /connect freighter/i })).toBeInTheDocument();
  });

  it('does not render GameView when no wallet is connected', () => {
    render(<App />);

    expect(screen.queryByTestId('game-view')).not.toBeInTheDocument();
  });
});

describe('App — wallet connection', () => {
  it('clicking Connect Freighter calls connectWallet', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /connect freighter/i }));

    expect(mockConnectWallet).toHaveBeenCalledOnce();
  });

  it('shows the connected wallet badge and hides the Connect button when connected', () => {
    stellarState.walletAddress = 'GABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890';
    stellarState.isConnected = true;

    render(<App />);

    expect(screen.queryByRole('button', { name: /connect freighter/i })).not.toBeInTheDocument();
    expect(screen.getByText(/✓ Connected/)).toBeInTheDocument();
  });

  it('renders GameView with the connected wallet address once connected', () => {
    stellarState.walletAddress = 'GPLAYER123';
    stellarState.isConnected = true;

    render(<App />);

    const gameView = screen.getByTestId('game-view');
    expect(gameView).toBeInTheDocument();
    expect(gameView.getAttribute('data-wallet')).toBe('GPLAYER123');
  });

  it('surfaces a walletError when useStellar reports one', () => {
    stellarState.walletAddress = null;
    stellarState.isConnected = false;
    stellarState.error = 'Freighter access request was declined';

    render(<App />);

    expect(screen.getByRole('alert')).toHaveTextContent(/declined/i);
  });

  it('does not render GameView when walletAddress is null even if isConnected is true', () => {
    // Edge case: isConnected flag may be briefly true before the address resolves.
    stellarState.walletAddress = null;
    stellarState.isConnected = true;

    render(<App />);

    expect(screen.queryByTestId('game-view')).not.toBeInTheDocument();
  });
});

describe('App — recently active players (#311)', () => {
  it('shows the recently active players widget on the landing page without a wallet', () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: /recently active/i })).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Recently active players' });
    expect(list).toHaveTextContent('GRECEN...AYER');
    expect(list).toHaveTextContent('2 systems');
  });
});

describe('App — leaderboard tab', () => {
  it('hides the leaderboard by default', () => {
    render(<App />);

    expect(screen.queryByLabelText('Leaderboard')).not.toBeInTheDocument();
  });

  it('shows real leaderboard data when the Leaderboard nav item is clicked', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /leaderboard/i }));

    const leaderboard = screen.getByLabelText('Leaderboard');
    expect(leaderboard).toBeInTheDocument();
    expect(screen.getByText('GTOPPLAYER')).toBeInTheDocument();
    expect(screen.getByText('9 systems')).toBeInTheDocument();
    expect(screen.getByText('#1')).toBeInTheDocument();
  });

  it('toggles the leaderboard closed when clicked again', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /leaderboard/i }));
    expect(screen.getByLabelText('Leaderboard')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /leaderboard/i }));
    expect(screen.queryByLabelText('Leaderboard')).not.toBeInTheDocument();
  });

  it('offers a skip link to the main landmark as the first link', () => {
    render(<App />);

    const [firstLink] = screen.getAllByRole('link');
    expect(firstLink).toHaveTextContent('Skip to content');
    expect(firstLink).toHaveAttribute('href', `#${screen.getByRole('main').id}`);
  });

  it('has no button nested inside a link', () => {
    const { container } = render(<App />);

    expect(screen.getByRole('link', { name: /view on github/i })).toBeInTheDocument();
    expect(container.querySelector('a button')).toBeNull();
  });
});

describe('App — game not online yet', () => {
  // A production build without the backend and contract settings.
  beforeEach(() => {
    vi.stubEnv('DEV', false);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    window.history.replaceState(null, '', '/');
  });

  it('says so and links to the roadmap', () => {
    render(<App />);

    expect(screen.getByText(/the game isn't online yet/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /roadmap/i })).toHaveAttribute(
      'href',
      'https://github.com/Ayinkx/soroban-empires#roadmap',
    );
  });

  it('leaves out everything that needs the game', () => {
    stellarState.walletAddress = 'GPLAYER';
    stellarState.isConnected = true;
    stellarState.error = 'wallet problem';
    render(<App />);

    expect(screen.queryByRole('button', { name: /connect freighter/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /leaderboard/i })).toBeNull();
    expect(screen.queryByText(/recently active/i)).toBeNull();
    expect(screen.queryByTestId('onboarding')).toBeNull();
    expect(screen.queryByTestId('game-view')).toBeNull();
    expect(screen.queryByText(/wallet problem/i)).toBeNull();
    // useStellar asks an already connected wallet for access as soon as it runs.
    expect(useStellar).not.toHaveBeenCalled();
    expect(useRecentlyActivePlayers).not.toHaveBeenCalled();
  });

  it('still shows the hero and the features', () => {
    render(<App />);

    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /view on github/i })).toBeInTheDocument();
    expect(screen.getByText('On-chain Galaxy')).toBeInTheDocument();
  });

  it('shows the notice for a shared battle link too', () => {
    window.history.replaceState(null, '', '/?battle=1');
    render(<App />);

    expect(screen.getByText(/the game isn't online yet/i)).toBeInTheDocument();
  });

  it('does not show the notice while the game is online', () => {
    vi.stubEnv('DEV', true);
    render(<App />);

    expect(screen.queryByText(/the game isn't online yet/i)).toBeNull();
    expect(screen.getByTestId('onboarding')).toBeInTheDocument();
  });
});
