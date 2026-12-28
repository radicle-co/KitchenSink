/**
 * Unit tests for `useProfileServiceClient` — the shared identity-client hook both apps wrap. The apps own only what is
 * platform-bound (the origin, the 401 side effect, the Clerk token template); this hook owns the token policy and the
 * memoization, so the two cannot drift apart again.
 */
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ProfileServiceClient, TokenSource } from '../../index.js';
import { isSessionSubjectChangedError } from '../subjectBoundToken.js';
import { useProfileServiceClient } from '../useProfileServiceClient.js';

/** A `build` double that records the token source it was handed and answers a distinct client per call. */
function recordingBuild() {
    const sources: TokenSource[] = [];
    const build = vi.fn((token: TokenSource): ProfileServiceClient => {
        sources.push(token);

        return {} as ProfileServiceClient;
    });

    return { build, sources };
}

/** A session in which one cook stays signed in. */
const COOK = { subject: 'user_A', identity: { session: { user: { id: 'user_A' } } } } as const;

describe('useProfileServiceClient', () => {
    it('builds the client over a token source that mints through the session and forwards forceRefresh', async () => {
        const getToken = vi.fn(async () => 'tok');
        const { build, sources } = recordingBuild();

        renderHook(() => useProfileServiceClient({ ...COOK, getToken, build, template: 'commise-native' }));
        const source = sources[0] as Exclude<TokenSource, string>;

        await expect(source({ forceRefresh: true })).resolves.toBe('tok');
        expect(getToken).toHaveBeenCalledWith({ template: 'commise-native', skipCache: true });
    });

    it('names no token template to Clerk when the app gives none', async () => {
        const getToken = vi.fn(() => Promise.resolve('tok'));
        const { build, sources } = recordingBuild();

        renderHook(() => useProfileServiceClient({ ...COOK, getToken, build }));
        await (sources[0] as Exclude<TokenSource, string>)();

        expect(getToken.mock.calls).toStrictEqual([[{ skipCache: false }]]);
    });

    it('builds the client once per session identity, not once per render', () => {
        const getToken = vi.fn(async () => 'tok');
        const { build } = recordingBuild();

        const { result, rerender } = renderHook(() => useProfileServiceClient({ ...COOK, getToken, build }));
        const first = result.current;
        rerender();

        expect(result.current).toBe(first);
        expect(build).toHaveBeenCalledTimes(1);
    });

    it('builds a new client when the session’s getToken changes', () => {
        const { build } = recordingBuild();

        const { rerender } = renderHook(({ getToken }) => useProfileServiceClient({ ...COOK, getToken, build }), {
            initialProps: { getToken: vi.fn(async () => 'a') },
        });
        rerender({ getToken: vi.fn(async () => 'b') });

        expect(build).toHaveBeenCalledTimes(2);
    });

    it('mints no token for a cook other than the one the client was built for', async () => {
        const identity = { session: { user: { id: 'user_A' } } };
        const getToken = vi.fn(() => Promise.resolve('tok-B'));
        const { build, sources } = recordingBuild();

        renderHook(() => useProfileServiceClient({ getToken, build, subject: 'user_A', identity }));
        identity.session = { user: { id: 'user_B' } };
        const source = sources[0] as Exclude<TokenSource, string>;

        await expect(source()).rejects.toSatisfy(isSessionSubjectChangedError);
        expect(getToken).not.toHaveBeenCalled();
    });

    it('builds a new client for another cook', () => {
        const getToken = vi.fn(() => Promise.resolve('tok'));
        const { build } = recordingBuild();

        const { rerender } = renderHook(
            ({ subject }) => useProfileServiceClient({ getToken, build, subject, identity: COOK.identity }),
            { initialProps: { subject: 'user_A' } },
        );
        rerender({ subject: 'user_B' });

        expect(build).toHaveBeenCalledTimes(2);
    });
});
