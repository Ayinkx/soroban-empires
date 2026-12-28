import { describe, it, expect, vi } from 'vitest';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { GalaxyClient } from './galaxy.js';
import { SorobanEmpiresClient } from './client.js';

const PLAYER = Keypair.random().publicKey();
const GALAXY_MAP = StrKey.encodeContract(Buffer.alloc(32, 6));

function makeClient(overrides: Record<string, ReturnType<typeof vi.fn>>): SorobanEmpiresClient {
  return {
    contractIds: { galaxyMap: GALAXY_MAP },
    ...overrides,
  } as unknown as SorobanEmpiresClient;
}

describe('getGridSize', () => {
  it('calls get_grid_size on the galaxy-map contract and returns the number', async () => {
    const simulateReadCall = vi.fn().mockResolvedValue(20);
    const galaxy = new GalaxyClient(makeClient({ simulateReadCall }));

    const size = await galaxy.getGridSize();

    expect(size).toBe(20);
    expect(simulateReadCall).toHaveBeenCalledWith(GALAXY_MAP, 'get_grid_size', []);
  });
});

describe('getPlayerSystems', () => {
  it('calls get_player_systems with the player address and returns the id list', async () => {
    const simulateReadCall = vi.fn().mockResolvedValue([2, 5, 9]);
    const galaxy = new GalaxyClient(makeClient({ simulateReadCall }));

    const systems = await galaxy.getPlayerSystems(PLAYER);

    expect(systems).toEqual([2, 5, 9]);
    expect(simulateReadCall).toHaveBeenCalledWith(GALAXY_MAP, 'get_player_systems', [
      expect.anything(),
    ]);
  });
});

describe('getSystem', () => {
  it("maps the contract's snake_case StarSystem fields to the SDK's camelCase shape", async () => {
    // Shape exactly as scValToNative would decode the real Rust struct —
    // field names are the struct's own, not a JS naming convention.
    const simulateReadCall = vi.fn().mockResolvedValue({
      owner: 'GOWNER',
      coord_x: 3,
      coord_y: 1,
      resource_type: 'Iron',
      resource_yield: 25,
      defense_rating: 12,
      last_claimed: 1000n,
    });
    const galaxy = new GalaxyClient(makeClient({ simulateReadCall }));

    const system = await galaxy.getSystem(7);

    expect(system).toEqual({
      systemId: 7,
      owner: 'GOWNER',
      coordX: 3,
      coordY: 1,
      resourceType: 'Iron',
      resourceYield: 25,
      defenseRating: 12,
      lastClaimed: 1000,
    });
  });

  it("maps an unclaimed system's null owner to null", async () => {
    const simulateReadCall = vi.fn().mockResolvedValue({
      owner: null,
      coord_x: 0,
      coord_y: 0,
      resource_type: 'Plasma',
      resource_yield: 10,
      defense_rating: 5,
      last_claimed: 0n,
    });
    const galaxy = new GalaxyClient(makeClient({ simulateReadCall }));

    const system = await galaxy.getSystem(0);

    expect(system.owner).toBeNull();
  });

  it('calls get_system with the system id', async () => {
    const simulateReadCall = vi.fn().mockResolvedValue({
      owner: null,
      coord_x: 0,
      coord_y: 0,
      resource_type: 'Iron',
      resource_yield: 10,
      defense_rating: 5,
      last_claimed: 0n,
    });
    const galaxy = new GalaxyClient(makeClient({ simulateReadCall }));

    await galaxy.getSystem(3);

    expect(simulateReadCall).toHaveBeenCalledWith(GALAXY_MAP, 'get_system', [expect.anything()]);
  });
});

describe('claimSystem', () => {
  it('submits a claim_system call for the given player and system', async () => {
    const submitTransaction = vi.fn().mockResolvedValue({ status: 'SUCCESS' });
    const galaxy = new GalaxyClient(makeClient({ submitTransaction }));
    const sign = vi.fn();

    await galaxy.claimSystem(PLAYER, 3, sign);

    expect(submitTransaction).toHaveBeenCalledTimes(1);
    const options = submitTransaction.mock.calls[0][0];
    expect(options.sourceAddress).toBe(PLAYER);
    expect(options.sign).toBe(sign);
  });
});

describe('abandonSystem', () => {
  it('submits an abandon_system call for the given player and system', async () => {
    const submitTransaction = vi.fn().mockResolvedValue({ status: 'SUCCESS' });
    const galaxy = new GalaxyClient(makeClient({ submitTransaction }));

    await galaxy.abandonSystem(PLAYER, 3, vi.fn());

    const { operation, sourceAddress } = submitTransaction.mock.calls[0][0];
    const call = operation.body.invokeHostFunctionOp.hostFunction.invokeContract;
    expect(sourceAddress).toBe(PLAYER);
    expect(call.functionName.toString()).toBe('abandon_system');
    expect(call.args).toHaveLength(2);
  });
});

describe('getPlayerSystemsPage', () => {
  it('calls get_player_systems_page with the address, offset and page size', async () => {
    const simulateReadCall = vi.fn().mockResolvedValue([5, 9]);
    const galaxy = new GalaxyClient(makeClient({ simulateReadCall }));

    const page = await galaxy.getPlayerSystemsPage(PLAYER, 2, 2);

    expect(page).toEqual([5, 9]);
    expect(simulateReadCall).toHaveBeenCalledWith(GALAXY_MAP, 'get_player_systems_page', [
      expect.anything(),
      expect.anything(),
      expect.anything(),
    ]);
  });
});

describe('resource type decoding', () => {
  const raw = {
    owner: null,
    coord_x: 0,
    coord_y: 0,
    resource_yield: 10,
    defense_rating: 5,
    last_claimed: 0n,
    upgrade_level: 0,
  };

  it('returns the name of a resource that the contract sends as an enum variant', async () => {
    const simulateReadCall = vi.fn().mockResolvedValue({ ...raw, resource_type: ['Iron'] });
    const galaxy = new GalaxyClient(makeClient({ simulateReadCall }));

    expect((await galaxy.getSystem(0)).resourceType).toBe('Iron');
  });

  it('throws on a resource it does not know', async () => {
    const simulateReadCall = vi.fn().mockResolvedValue({ ...raw, resource_type: ['Gold'] });
    const galaxy = new GalaxyClient(makeClient({ simulateReadCall }));

    await expect(galaxy.getSystem(0)).rejects.toThrow('Unknown resource type returned: Gold');
  });
});
