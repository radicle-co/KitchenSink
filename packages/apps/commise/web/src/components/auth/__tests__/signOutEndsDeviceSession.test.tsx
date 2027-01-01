// @vitest-environment jsdom
/**
 * The sign-out command ends the device session BEFORE it leaves (D18, ADR-0054, ADR-0057), with nothing between the
 * two doubled: the real `endDeviceSession` over jsdom's real storage. `useSignOutAndLeave.test.tsx` doubles
 * `endDeviceSession` to pin the ordering against Clerk, so it cannot see what the call removes; this suite can.
 *
 * The kept cooking session is the case that needs it: the leave is a full document load, so a removal left to an effect
 * can lose the race and leave the last cook's record on the device. `navigateTo` here records what it held on leaving.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';

const { clerkState, loadSafeSignOut } = vi.hoisted(() => ({
    clerkState: { loaded: true, status: 'ready', session: { id: 'sess_live' } as { id: string } | null },
    loadSafeSignOut: vi.fn(),
}));
vi.mock('@clerk/nextjs', () => ({
    useClerk: () => ({
        signOut: vi.fn(),
        get loaded() {
            return clerkState.loaded;
        },
        get status() {
            return clerkState.status;
        },
        get session() {
            return clerkState.session;
        },
    }),
    useAuth: () => ({ signOut: loadSafeSignOut, userId: 'user_cook' }),
}));
vi.mock('@/lib/basePath', () => ({ withBasePath: (p: string) => p }));

/** The kept-session keys the device held when the command left. */
const { keptKeysAtLeave, navigateTo } = vi.hoisted(() => {
    const keptKeysAtLeave: string[][] = [];

    return {
        keptKeysAtLeave,
        navigateTo: vi.fn(() => {
            keptKeysAtLeave.push(Object.keys(window.localStorage).filter((key) => key.startsWith('cook.v2.')));
        }),
    };
});
vi.mock('@/lib/navigation', () => ({ navigateTo }));

const { useSignOutAndLeave } = await import('../useSignOutAndLeave');

beforeEach(() => {
    clerkState.session = { id: 'sess_live' };
    loadSafeSignOut.mockReset().mockImplementation(async () => {
        clerkState.session = null;
    });
    keptKeysAtLeave.length = 0;
    window.localStorage.setItem('cook.v2.user_cook', '{"v":1,"rev":1,"entries":{},"timers":[]}');
    navigateTo.mockClear();
});

afterEach(() => {
    cleanup();
    window.localStorage.clear();
});

describe('useSignOutAndLeave — the device session ends before the leave', () => {
    it('⛔ removes the kept cooking session from localStorage before it navigates away (mutant: the wrapper does not pass the store)', async () => {
        const { result } = renderHook(() => useSignOutAndLeave());

        await result.current.signOutAndLeave();

        expect(keptKeysAtLeave).toEqual([[]]);
    });

    it('keeps the kept session when the sign-out could not be proven', async () => {
        loadSafeSignOut.mockImplementationOnce(async () => undefined);
        const { result } = renderHook(() => useSignOutAndLeave());

        await expect(result.current.signOutAndLeave()).rejects.toThrow();

        expect(navigateTo).not.toHaveBeenCalled();
        expect(window.localStorage.getItem('cook.v2.user_cook')).not.toBeNull();
    });
});
