/**
 * @module session/useProfileServiceClient — the identity client every app hook is built by.
 *
 * The apps own what is platform-bound: the identity origin, whether a 401 redirects (web) or not (mobile), and the Clerk
 * token template (native tokens are `azp`-less). This hook owns the rest — the token policy ({@link tokenSourceFrom}:
 * no token means no request, `forceRefresh` reaches Clerk), the binding to one cook ({@link subjectBoundToken},
 * ADR-0054) and the memoization — so the two platforms cannot drift on any of them.
 *
 * Pattern: **Factory** (the app injects `build`, the one construction site for its client) behind a **headless hook**.
 */
import type { TokenSource } from '@kitchensink/retry-after/bearer-replay';
import { useMemo } from 'react';

import type { ProfileServiceClient } from '../profileServiceClient.js';
import { subjectBoundToken, type SessionSubjectSource } from './subjectBoundToken.js';
import { tokenSourceFrom, type ClerkGetToken } from './tokenSourceFrom.js';

/** What an app supplies to get its identity client. */
export interface ProfileServiceClientInput {
    /** The session's load-safe `getToken` (`useAuth().getToken` on either platform). */
    readonly getToken: ClerkGetToken;
    /** The cook the client is built for (`useAuth().userId`), or `undefined` when nobody is signed in. */
    readonly subject: string | undefined;
    /** The identity client whose LIVE session every mint is checked against (`useClerk()` on either platform). */
    readonly identity: SessionSubjectSource;
    /** Builds the app's client around the token source. A stable (module-level) function. */
    readonly build: (token: TokenSource) => ProfileServiceClient;
    /** The Clerk JWT template to mint from, when the platform needs one. */
    readonly template?: string;
}

/**
 * The identity client for the signed-in cook, rebuilt when the cook or the session's `getToken` changes. It mints a
 * token only for that cook.
 *
 * @param input - The session, the cook, the app's builder and the optional token template.
 * @returns The memoized client.
 */
export function useProfileServiceClient({
    getToken,
    subject,
    identity,
    build,
    template,
}: ProfileServiceClientInput): ProfileServiceClient {
    return useMemo(() => {
        // One proxy for the client's life: it remembers the cook it first minted for.
        const mint = subjectBoundToken(subject, identity, async (skipCache) => {
            const token = await getToken({ ...(template === undefined ? {} : { template }), skipCache });

            return token ?? null;
        });

        return build(tokenSourceFrom(async (options) => mint(options?.skipCache ?? false)));
    }, [getToken, subject, identity, build, template]);
}
