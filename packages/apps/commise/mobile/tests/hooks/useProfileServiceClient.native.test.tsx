// @vitest-environment jsdom
/**
 * The phone's identity client when the cook's session has ended while the screen stays: no token means no request. The
 * app's real client and token source run; only Clerk and `fetch` are doubled.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { isUnauthorizedError } from '@commise/features-account';

const { clerk, getToken } = vi.hoisted(() => ({
    clerk: { session: null as { readonly user: { readonly id: string } } | null },
    getToken: vi.fn(),
}));

vi.mock('@clerk/expo', () => ({ useAuth: () => ({ getToken, userId: 'user_A' }), useClerk: () => clerk }));

const { useProfileServiceClient } = await import('../../src/hooks/useProfileServiceClient.js');

const fetchMock = vi.fn();

beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    getToken.mockReset();
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('useProfileServiceClient (mobile) — a session that ended', () => {
    it.each([
        ['before the token is asked for', null],
        ['while the token is being made', { user: { id: 'user_A' } }],
    ])('sends nothing when it ended %s', async (_name, atStart) => {
        clerk.session = atStart;
        getToken.mockImplementation(() => {
            clerk.session = null;

            return Promise.resolve(null);
        });
        const { result } = renderHook(() => useProfileServiceClient());

        await expect(result.current.eraseMe()).rejects.toSatisfy(isUnauthorizedError);

        expect(fetchMock).not.toHaveBeenCalled();
    });
});
