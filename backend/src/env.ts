import { existsSync } from 'fs';

/** Loads variables from an env file if it exists. Variables already set are kept. */
export function loadEnv(path: string): void {
  if (existsSync(path)) {
    process.loadEnvFile(path);
  }
}

// Runs on import, so that index.ts can load it before modules that read the environment.
loadEnv('.env');
