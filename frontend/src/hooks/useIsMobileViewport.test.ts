import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MOBILE_VIEWPORT_QUERY, useIsMobileViewport } from './useIsMobileViewport';

type Listener = (event: { matches: boolean }) => void;

/** Installs a fake `matchMedia` whose match can be changed like a window resize. */
function stubMatchMedia(matches: boolean) {
  const listeners = new Set<Listener>();
  const matchMedia = vi.fn(() => ({
    matches,
    addEventListener: (_type: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_type: string, listener: Listener) => listeners.delete(listener),
  }));
  vi.stubGlobal('matchMedia', matchMedia);
  const resize = (next: boolean) => act(() => listeners.forEach((l) => l({ matches: next })));
  return { listeners, matchMedia, resize };
}

afterEach(() => vi.unstubAllGlobals());

describe('useIsMobileViewport', () => {
  it.each([true, false])('starts with the current match (%s)', (matches) => {
    const { matchMedia } = stubMatchMedia(matches);

    expect(renderHook(useIsMobileViewport).result.current).toBe(matches);
    expect(matchMedia).toHaveBeenCalledWith(MOBILE_VIEWPORT_QUERY);
  });

  it('follows the viewport in both directions', () => {
    const { resize } = stubMatchMedia(false);
    const { result } = renderHook(useIsMobileViewport);

    resize(true);
    expect(result.current).toBe(true);
    resize(false);
    expect(result.current).toBe(false);
  });

  it('stops listening when it unmounts', () => {
    const { listeners } = stubMatchMedia(false);
    const { unmount } = renderHook(useIsMobileViewport);
    expect(listeners.size).toBe(1);

    unmount();

    expect(listeners.size).toBe(0);
  });

  it('returns false where matchMedia does not exist', () => {
    vi.stubGlobal('matchMedia', undefined);

    expect(renderHook(useIsMobileViewport).result.current).toBe(false);
  });
});
