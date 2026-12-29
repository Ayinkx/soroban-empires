import { SorobanEmpiresClient, SorobanEmpiresClientConfig } from '@soroban-empires/sdk';

/** Reads one required env var, or throws a clear error naming which one is missing. */
function requireEnv(env: Record<string, string | undefined>, key: string): string {
  const value = env[key];
  if (!value) {
    throw new Error(`${key} is not set`);
  }
  return value;
}

/** Maps raw VITE_ env vars to a SorobanEmpiresClientConfig, validating all are present. */
export function buildSorobanEmpiresClientConfig(
  env: Record<string, string | undefined>,
): SorobanEmpiresClientConfig {
  return {
    rpcUrl: requireEnv(env, 'VITE_SOROBAN_RPC_URL'),
    networkPassphrase: requireEnv(env, 'VITE_NETWORK_PASSPHRASE'),
    contractIds: {
      galaxyMap: requireEnv(env, 'VITE_CONTRACT_GALAXY_MAP'),
      resources: requireEnv(env, 'VITE_CONTRACT_RESOURCES'),
      fleet: requireEnv(env, 'VITE_CONTRACT_FLEET'),
      battle: requireEnv(env, 'VITE_CONTRACT_BATTLE'),
      ...(env.VITE_CONTRACT_ALLIANCE ? { alliance: env.VITE_CONTRACT_ALLIANCE } : {}),
    },
  };
}

/** Every setting the game needs before a visitor can play. */
const GAME_SETTINGS = [
  'VITE_BACKEND_URL',
  'VITE_SOROBAN_RPC_URL',
  'VITE_NETWORK_PASSPHRASE',
  'VITE_CONTRACT_GALAXY_MAP',
  'VITE_CONTRACT_RESOURCES',
  'VITE_CONTRACT_FLEET',
  'VITE_CONTRACT_BATTLE',
  'VITE_RESOURCE_ISSUER',
];

/**
 * Tells whether this build can run the game, or should show only the landing page.
 * In development it is always true, so a missing setting shows its own error.
 */
export function isGameOnline(env: Record<string, unknown>): boolean {
  return Boolean(env.DEV) || GAME_SETTINGS.every((key) => Boolean(env[key]));
}

let cachedClient: SorobanEmpiresClient | null = null;

/** Returns a shared SorobanEmpiresClient instance, built from Vite's env vars on first use. */
export function getSorobanEmpiresClient(): SorobanEmpiresClient {
  if (!cachedClient) {
    cachedClient = new SorobanEmpiresClient(buildSorobanEmpiresClientConfig(import.meta.env));
  }
  return cachedClient;
}

/** Reads the address that issued the IRON/NRGY/PLSM assets, which trustlines must name. */
export function readResourceIssuer(env: Record<string, string | undefined>): string {
  return requireEnv(env, 'VITE_RESOURCE_ISSUER');
}

/** Returns the resource asset issuer from Vite's env vars. */
export function getResourceIssuer(): string {
  return readResourceIssuer(import.meta.env);
}

export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';
export const MAINNET_PASSPHRASE = 'Public Global Stellar Network ; September 2015';

export type NetworkLabel = 'Testnet' | 'Mainnet' | 'Unknown network';

/** Maps a Stellar network passphrase to a human-readable network label. */
export function getNetworkLabel(passphrase: string | undefined): NetworkLabel {
  if (passphrase === MAINNET_PASSPHRASE) {
    return 'Mainnet';
  }
  if (passphrase === TESTNET_PASSPHRASE) {
    return 'Testnet';
  }
  return 'Unknown network';
}

/** Returns the label for the network configured via Vite's env vars. */
export function getConfiguredNetworkLabel(): NetworkLabel {
  return getNetworkLabel(import.meta.env.VITE_NETWORK_PASSPHRASE);
}
