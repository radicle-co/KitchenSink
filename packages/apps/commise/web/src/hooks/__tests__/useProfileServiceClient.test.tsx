// @vitest-environment jsdom
/**
 * The web identity client when the cook's session has ended while the page stays: no token means no request, and the
 * viewer is sent to sign-in. The app's real client and token source run; only Clerk, `fetch` and the redirect are doubled.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { isUnauthorizedError } from '@commise/features-account';

const { clerk, getToken, redirectToSignInOnce } = vi.hoisted(() => ({
    clerk: { session: null as { readonly user: { readonly id: string } } | null },
    getToken: vi.fn(),
    redirectToSignInOnce: vi.fn(),
}));

vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ getToken, userId: 'user_A' }), useClerk: () => clerk }));
vi.mock('@/lib/unauthorizedRedirect', () => ({ redirectToSignInOnce }));

const { useProfileServiceClient } = await import('@/hooks/useProfileServiceClient');

const fetchMock = vi.fn();

beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    redirectToSignInOnce.mockReset();
    getToken.mockReset();
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('useProfileServiceClient (web) — a session that ended', () => {
    it.each([
        ['before the token is asked for', null],
        ['while the token is being made', { user: { id: 'user_A' } }],
    ])('sends nothing and goes to sign-in when it ended %s', async (_name, atStart) => {
        clerk.session = atStart;
        getToken.mockImplementation(() => {
            clerk.session = null;

            return Promise.resolve(null);
        });
        const { result } = renderHook(() => useProfileServiceClient());

        await expect(result.current.eraseMe()).rejects.toSatisfy(isUnauthorizedError);

        expect(fetchMock).not.toHaveBeenCalled();
        expect(redirectToSignInOnce).toHaveBeenCalledTimes(1);
    });
});
