/**
 * Tests for the mobile `useUserProfile`/`useUpdateProfile`/`useDeleteAccount` hooks (DA10-c) — now built on
 * the typed `ProfileServiceClient` instead of the retired `services/api.ts` `getUserMe`/`patchUserMe`/
 * `deleteUserMe`. `@clerk/expo` is mocked; assertions observe the ACTUAL outgoing `fetch` call (URL, method,
 * body, bearer token, `skipCache` policy) — the same coverage `tests/api.test.ts` used to pin at the
 * `services/api.ts` layer, relocated here now that the hooks own the request directly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuth, useClerk } from '@clerk/expo';
import type { ReactNode } from 'react';
import { createElement } from 'react';

// Until a case arranges its own, no live session is loaded, so the client is bound to the first cook it mints for.
const { noSession } = vi.hoisted(() => ({ noSession: { session: undefined } }));
vi.mock('@clerk/expo', () => ({ useAuth: vi.fn(), useClerk: vi.fn(() => noSession) }));

const { endDeviceSession } = vi.hoisted(() => ({ endDeviceSession: vi.fn(async () => undefined) }));
vi.mock('../../src/storage/deviceSession.js', () => ({ endDeviceSession }));
// The close's `leave` step clears the store-review record first (S12 U2); the record's storage is its own suite's subject.
vi.mock('../../src/storage/storeReviewRecord.js', () => ({
    nativeStoreReviewRecord: { clear: vi.fn(() => Promise.resolve()) },
}));

import { makeUserProfile, makeUserProfileUser } from '@commise/features-account/testing';
import type { DeleteUserMeResponse, EraseUserMeResponse } from '@kitchensink/schema-identity';

import { isClosureStepError } from '@commise/features-account';
import { useEraseAccount } from '@commise/features-account/danger';
import { useDeleteAccount } from '../../src/hooks/useDeleteAccount.js';
import { useProfileServiceClient } from '../../src/hooks/useProfileServiceClient.js';
import { useUpdateProfile } from '../../src/hooks/useUpdateProfile.js';
import { useUserProfile } from '../../src/hooks/useUserProfile.js';

const useAuthMock = vi.mocked(useAuth);
const useClerkMock = vi.mocked(useClerk);

function wrapper({ children }: { children: ReactNode }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

    return createElement(QueryClientProvider, { client }, children);
}

/**
 * A COMPLETE `UserProfile`, because `ProfileServiceClient` now PARSES its response against
 * `@kitchensink/schema-identity`'s `userProfileSchema` instead of casting it.
 *
 * It was `{ user: { id: 'usr_1', displayName: 'Ada' }, account: {} }` — two of seven `user` fields and none of
 * `account`'s five — which passed only because the client ended in `JSON.parse(text) as T`. These cases assert
 * the outgoing `fetch` (URL, method, body, token policy), and they were doing so against a body the identity
 * service cannot send. Shared factory, so the web hook's suite and this one cannot disagree about what a valid
 * profile is.
 */
const profile = makeUserProfile({ user: makeUserProfileUser({ id: 'usr_1', displayName: 'Ada' }) });

/**
 * The real `202 Accepted` body of `DELETE /api/v1/users/me`.
 *
 * `202` and not `204` because closure is ASYNCHRONOUS — the reversible Clerk ban is handed to the deletion
 * worker — so the response acknowledges the request rather than its completion, which is why it HAS a body.
 * This case used to answer `json: () => ({})` with `text: () => ''`, i.e. an EMPTY body, which took the
 * bodyless short-circuit and never exercised the parse at all.
 */
const deletion: DeleteUserMeResponse = {
    sub: '01JQZX0000000000000000USER',
    deletedAt: '2026-01-01T00:00:00.000Z',
    message: 'Account closure accepted.',
};

beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve(profile),
        text: () => Promise.resolve(JSON.stringify(profile)),
    } as Response);
});

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('useUserProfile (mobile)', () => {
    it('GETs /api/v1/users/me with a template + skipCache-true (always force-refreshed) token', async () => {
        const getToken = vi.fn().mockResolvedValue('tok_fresh');
        useAuthMock.mockReturnValue({ getToken, isSignedIn: true } as unknown as ReturnType<typeof useAuth>);

        const { result } = renderHook(() => useUserProfile(), { wrapper });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));

        expect(getToken).toHaveBeenCalledWith({ template: 'commise-native', skipCache: true });
        const [url, init] = vi.mocked(global.fetch).mock.calls[0] as [
            string,
            RequestInit & { headers: Record<string, string> },
        ];
        expect(url).toContain('/api/v1/users/me');
        expect(init.method).toBe('GET');
        expect(init.headers['authorization']).toBe('Bearer tok_fresh');
        expect(result.current.data).toEqual(profile);
    });

    it('does not fetch when signed out (query disabled)', () => {
        useAuthMock.mockReturnValue({
            getToken: vi.fn(),
            isSignedIn: false,
        } as unknown as ReturnType<typeof useAuth>);

        const { result } = renderHook(() => useUserProfile(), { wrapper });

        expect(result.current.fetchStatus).toBe('idle');
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('surfaces a typed UnauthorizedError, without fetching, when no session token is available', async () => {
        useAuthMock.mockReturnValue({
            getToken: vi.fn().mockResolvedValue(null),
            isSignedIn: true,
        } as unknown as ReturnType<typeof useAuth>);

        const { result } = renderHook(() => useUserProfile(), { wrapper });

        await waitFor(() => expect(result.current.isError).toBe(true));

        expect(result.current.error).toMatchObject({ name: 'UnauthorizedError' });
        expect(global.fetch).not.toHaveBeenCalled();
    });
});

describe('useUpdateProfile (mobile)', () => {
    it('PATCHes /api/v1/users/me with a NON-forced (cache-allowed) token and the update body', async () => {
        const getToken = vi.fn().mockResolvedValue('tok_cached');
        useAuthMock.mockReturnValue({ getToken } as unknown as ReturnType<typeof useAuth>);

        const { result } = renderHook(() => useUpdateProfile(), { wrapper });
        result.current.mutate({ displayName: 'Ada Lovelace', avatarKey: null });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));

        expect(getToken).toHaveBeenCalledWith({ template: 'commise-native', skipCache: false });
        const [url, init] = vi.mocked(global.fetch).mock.calls[0] as [
            string,
            RequestInit & { headers: Record<string, string> },
        ];
        expect(url).toContain('/api/v1/users/me');
        expect(url).not.toContain('/api/v1/profiles/me');
        expect(init.method).toBe('PATCH');
        expect(init.body).toBe(JSON.stringify({ displayName: 'Ada Lovelace', avatarKey: null }));
    });
});

/**
 * The CLOSURE's exit (ADR-0009). It used to call `useAuth().signOut()` itself: no post-condition, so a sign-out that
 * resolved having revoked nothing reported success, and no `endDeviceSession`, so the closed cook's drafts and outbox
 * stayed on the device. It now issues the app's ONE sign-out command, `useSignOutAndVerify`, which these cases run for
 * real — only Clerk and the device storage are doubled.
 */
describe('useDeleteAccount (mobile)', () => {
    /** A Clerk client whose session ends when `signOut` runs, unless a case says otherwise. */
    function arrangeClerk(options: { readonly sessionSurvives?: boolean } = {}) {
        const session = { id: 'sess_live', user: { id: 'user_cook' } };
        const clerk = { loaded: true, status: 'ready', session: session as typeof session | null };
        const rawSignOut = vi.fn().mockResolvedValue(undefined);
        const signOut = vi.fn(async () => {
            if (options.sessionSurvives !== true) {
                clerk.session = null;
            }
        });
        const getToken = vi.fn().mockResolvedValue('tok_cached');
        useAuthMock.mockReturnValue({ getToken, signOut, userId: 'user_cook' } as unknown as ReturnType<
            typeof useAuth
        >);
        useClerkMock.mockReturnValue({
            signOut: rawSignOut,
            get loaded() {
                return clerk.loaded;
            },
            get status() {
                return clerk.status;
            },
            get session() {
                return clerk.session;
            },
        } as unknown as ReturnType<typeof useClerk>);
        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 202,
            json: () => Promise.resolve(deletion),
            text: () => Promise.resolve(JSON.stringify(deletion)),
        } as Response);

        return { signOut, rawSignOut };
    }

    it('DELETEs /api/v1/users/me, then signs out through the VERIFIED command and ends the device session', async () => {
        const { signOut, rawSignOut } = arrangeClerk();

        const { result } = renderHook(() => useDeleteAccount(), { wrapper });
        result.current.mutate();

        await waitFor(() => expect(result.current.isSuccess).toBe(true));

        const [url, init] = vi.mocked(global.fetch).mock.calls[0] as [string, RequestInit];
        expect(url).toContain('/api/v1/users/me');
        expect(init.method).toBe('DELETE');
        // The load-safe wrapper, never the premount-queuing raw method.
        expect(signOut).toHaveBeenCalledTimes(1);
        expect(rawSignOut).not.toHaveBeenCalled();
        expect(endDeviceSession).toHaveBeenCalledWith('user_cook');
        // The order is the point: nothing is signed out until the closure is accepted.
        expect(vi.mocked(global.fetch).mock.invocationCallOrder[0]).toBeLessThan(
            signOut.mock.invocationCallOrder[0] ?? 0,
        );
    });

    it('FAILS, keeping the device state, when the sign-out resolved but the session is still live', async () => {
        arrangeClerk({ sessionSurvives: true });

        const { result } = renderHook(() => useDeleteAccount(), { wrapper });
        result.current.mutate();

        await waitFor(() => expect(result.current.isError).toBe(true));

        expect(endDeviceSession).not.toHaveBeenCalled();
        // The closure WAS accepted and only leaving failed: the surface needs that fact to stop offering a second close.
        expect(isClosureStepError(result.current.error, 'exit')).toBe(true);
    });

    it('does not sign out when the closure itself is refused', async () => {
        const { signOut } = arrangeClerk();
        global.fetch = vi.fn().mockResolvedValue({
            ok: false,
            status: 500,
            json: () => Promise.resolve({ message: 'boom' }),
            text: () => Promise.resolve(JSON.stringify({ message: 'boom' })),
        } as Response);

        const { result } = renderHook(() => useDeleteAccount(), { wrapper });
        result.current.mutate();

        await waitFor(() => expect(result.current.isError).toBe(true));

        expect(signOut).not.toHaveBeenCalled();
        expect(isClosureStepError(result.current.error, 'close')).toBe(true);
    });
});

/**
 * The ACCOUNT-level ERASURE (plan U2) — the irreversible sibling of the closure above, and the call that makes
 * an erasure reach anything beyond the recipe service. It shipped with no test on either platform: every suite
 * that drives the erase flow doubles this hook at its own seam, so nothing observed what it actually sends.
 *
 * The `202 Accepted` body of `POST /api/v1/users/me/erasure`, which the client PARSES against
 * `eraseUserMeResponseSchema` — an incomplete literal would not survive the parse.
 */
const erasure: EraseUserMeResponse = {
    sub: '01JQZX0000000000000000USER',
    erasedAt: '2026-08-16T00:00:00.000Z',
    message: 'Account erasure initiated.',
};

describe('useEraseAccount (mobile)', () => {
    /** Answer the next `fetch` with the accepted-erasure body. */
    function stubAcceptedErasure(): void {
        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 202,
            json: () => Promise.resolve(erasure),
            text: () => Promise.resolve(JSON.stringify(erasure)),
        } as Response);
    }

    it('POSTs the ERASURE endpoint — not the recoverable closure — with a native-template bearer', async () => {
        const getToken = vi.fn().mockResolvedValue('tok_cached');
        useAuthMock.mockReturnValue({ getToken } as unknown as ReturnType<typeof useAuth>);
        stubAcceptedErasure();

        const { result } = renderHook(() => useEraseAccount(useProfileServiceClient()), { wrapper });
        result.current.mutate();

        await waitFor(() => expect(result.current.isSuccess).toBe(true));

        const [url, init] = vi.mocked(global.fetch).mock.calls[0] as [
            string,
            RequestInit & { headers: Record<string, string> },
        ];
        expect(url).toContain('/api/v1/users/me/erasure');
        expect(init.method).toBe('POST');
        // ⛔ The closure is `DELETE /api/v1/users/me`. Collapsing the irreversible action onto the recoverable
        // one would leave a user who was told their data was destroyed with a live, signed-in-able account.
        expect(init.method).not.toBe('DELETE');
        // Native tokens are `azp`-less, so identity only admits them from this template.
        expect(getToken).toHaveBeenCalledWith({ template: 'commise-native', skipCache: false });
        expect(result.current.data).toEqual(erasure);
    });

    /**
     * ⛔ Unlike `useDeleteAccount`, the erasure command must NOT sign out. The erase FLOW owns the exit,
     * because it may only leave once BOTH legs (recipes, then the account) are accepted and the session is
     * PROVEN dead (ADR-0009). A sign-out inside this mutation would resurrect the original U2 failure mode:
     * the viewer is returned to the sign-in page as though it worked, whatever the account's real fate.
     */
    it('does NOT sign the viewer out — the erase flow owns the verified exit', async () => {
        const getToken = vi.fn().mockResolvedValue('tok_cached');
        const signOut = vi.fn().mockResolvedValue(undefined);
        useAuthMock.mockReturnValue({ getToken, signOut } as unknown as ReturnType<typeof useAuth>);
        stubAcceptedErasure();

        const { result } = renderHook(() => useEraseAccount(useProfileServiceClient()), { wrapper });
        result.current.mutate();

        await waitFor(() => expect(result.current.isSuccess).toBe(true));

        expect(signOut).not.toHaveBeenCalled();
    });

    it('reports a REJECTED erasure as an error rather than resolving', async () => {
        const failure = { code: 'SERVICE_UNAVAILABLE', message: 'Erasure could not be accepted.' };
        useAuthMock.mockReturnValue({
            getToken: vi.fn().mockResolvedValue('tok_cached'),
        } as unknown as ReturnType<typeof useAuth>);
        global.fetch = vi.fn().mockResolvedValue({
            ok: false,
            status: 503,
            json: () => Promise.resolve(failure),
            text: () => Promise.resolve(JSON.stringify(failure)),
        } as Response);

        const { result } = renderHook(() => useEraseAccount(useProfileServiceClient()), { wrapper });
        result.current.mutate();

        await waitFor(() => expect(result.current.isError).toBe(true));

        // A resolved-on-failure mutation is what would let the caller's `onSuccess` end the session for an
        // account that still exists — the U2 defect, one layer down.
        expect(result.current.isSuccess).toBe(false);
    });

    it('sends no erasure request at all when the session yields no token', async () => {
        useAuthMock.mockReturnValue({
            getToken: vi.fn().mockResolvedValue(null),
        } as unknown as ReturnType<typeof useAuth>);
        stubAcceptedErasure();

        const { result } = renderHook(() => useEraseAccount(useProfileServiceClient()), { wrapper });
        result.current.mutate();

        await waitFor(() => expect(result.current.isError).toBe(true));

        expect(result.current.error).toMatchObject({ name: 'UnauthorizedError' });
        expect(global.fetch).not.toHaveBeenCalled();
    });
});
