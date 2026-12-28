import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ResourceBalances } from './ResourceBalances';

describe('ResourceBalances', () => {
  it('renders balances for each resource type', () => {
    render(<ResourceBalances balances={{ Iron: 120n, Energy: 45n, Plasma: 10n }} />);
    expect(screen.getByText('IRON')).toBeInTheDocument();
    expect(screen.getByText('NRGY')).toBeInTheDocument();
    expect(screen.getByText('PLSM')).toBeInTheDocument();
    expect(screen.getByText('120')).toBeInTheDocument();
  });

  it('shows zero balances without crashing', () => {
    render(<ResourceBalances balances={{ Iron: 0n, Energy: 0n, Plasma: 0n }} />);
    expect(screen.getByText('IRON')).toBeInTheDocument();
    expect(screen.getAllByText('0')).toHaveLength(3);
  });

  it('says so when balances are unavailable', () => {
    render(<ResourceBalances balances={null} />);

    expect(screen.getByText('Your resources could not be loaded.')).toBeInTheDocument();
  });
});
