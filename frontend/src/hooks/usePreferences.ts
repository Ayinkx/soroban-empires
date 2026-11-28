import { useState, useEffect } from 'react';

const PREFERENCES_KEY = 'soroban-empires-preferences';

export interface Preferences {
  theme: 'dark' | 'light';
  soundEffects: boolean;
  notifications: boolean;
}

const DEFAULT_PREFERENCES: Preferences = {
  theme: 'dark',
  soundEffects: true,
  notifications: true,
};

function getStoredPreferences(): Preferences {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_PREFERENCES;
    const stored = localStorage.getItem(PREFERENCES_KEY);
    if (!stored) return DEFAULT_PREFERENCES;
    return { ...DEFAULT_PREFERENCES, ...JSON.parse(stored) };
  } catch {
    // Private-mode browsers can throw on read; fall back to defaults.
    return DEFAULT_PREFERENCES;
  }
}

export function usePreferences() {
  const [preferences, setPreferencesState] = useState<Preferences>(getStoredPreferences);

  useEffect(() => {
    try {
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
    } catch {
      // Preferences are a convenience; a rejected write must not break rendering.
    }
    if (preferences.theme) {
      document.documentElement.setAttribute('data-theme', preferences.theme);
    }
  }, [preferences]);

  const setPreferences = (update: Partial<Preferences>) => {
    setPreferencesState((prev) => ({ ...prev, ...update }));
  };

  return { preferences, setPreferences };
}
