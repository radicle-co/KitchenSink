/**
 * @module session/signOutAndVerify — the CROSS-PLATFORM core of the app's sign-out command.
 *
 * ⚠️ DELIBERATE — see `docs/architecture/decisions/0009-clerk-signout-load-gate.md` before dropping the
 * post-condition or the `error`-status short-circuit. Undoing either restores a sign-out that RESOLVES
 * without revoking, and tells the viewer they left when they did not.
 *
 * Pattern: **Command** — one authoritative representation of "end this viewer's session, and prove it
 * ended". The platform hooks (`useSignOutAndLeave` on web, `useSignOutAndVerify` on mobile) are thin
 * **adapters**: each supplies its own SDK's load-safe `signOut` plus its client object, and owns whatever
 * "leaving" means on that platform (web replaces the document; mobile's auth gate re-renders on its own).
 * This module owns the part that is identical on both and must never diverge — the ordering, and the
 * fail-closed post-condition.
 *
 * **Why the post-condition is the load-bearing guard.** Clerk exposes two `signOut`s and only one is
 * load-safe: `useAuth().signOut` awaits clerk-js (`createSignOut` → `await clerkLoaded(clerk)`), while
 * `useClerk().signOut` is the raw `IsomorphicClerk` method that QUEUES the call in `premountMethodCalls`
 * during the bootstrap and **resolves having revoked nothing**. Callers must pass the load-safe one — but
 * `clerkLoaded` is an undocumented Clerk internal, so this command does not RELY on it: after the sign-out
 * resolves, the client must be loaded and hold no session, or the command throws. That assertion fails
 * CLOSED on any silent no-op, today's premount queue or a future regression in Clerk's wrapper alike, and
 * unlike a "did we call the right function" check it is an assertion about the actual security property.
 *
 * **Why `status === 'error'` short-circuits.** Clerk's load awaiter settles only on `ready`/`degraded`; on
 * `error` it never settles, so delegating would leave the caller's busy state spinning forever (B17). It
 * throws instead, which callers surface as a retryable failure.
 */

import { liveSubjectOf, SessionSubjectChangedError } from './subjectBoundToken.js';

/** The identity client's bootstrap status, as both platform SDKs report it (`ClerkStatus`). */
export type SignOutClientStatus = 'degraded' | 'error' | 'loading' | 'ready';

/**
 * The (structural) slice of the identity client this command reads. Deliberately minimal: it is satisfied
 * by `useClerk()` on either platform without either platform's SDK being imported here.
 */
export interface SignOutVerificationClient {
    /** The client's bootstrap status. */
    readonly status: SignOutClientStatus;
    /** Whether the client SDK has finished loading (`false` for the whole bootstrap window). */
    readonly loaded: boolean;
    /** The active session, if any. `undefined` before the SDK is attached, `null` once signed out. */
    readonly session: { readonly id: string; readonly user: { readonly id: string } | null } | null | undefined;
}

/**
 * A sign-out that could not be PROVEN to have ended the session — either because the client failed to
 * load, or because it resolved while a session was still live. Never surfaced raw to a viewer; callers
 * translate it into their own localized copy.
 */
export class SignOutNotVerifiedError extends Error {
    public constructor(message: string) {
        super(message);
        this.name = 'SignOutNotVerifiedError';
        Object.setPrototypeOf(this, SignOutNotVerifiedError.prototype);
    }
}

/** Type guard for {@link SignOutNotVerifiedError}. */
export function isSignOutNotVerifiedError(error: unknown): error is SignOutNotVerifiedError {
    return error instanceof SignOutNotVerifiedError;
}

/**
 * End the viewer's session through the caller's load-safe `signOut`, then PROVE it ended. With the client loaded and no
 * session live, `signOut` is not called: Clerk's ends every session the browser holds, which can be another cook's.
 *
 * @param client - The identity client, read for the post-condition (pass `useClerk()`).
 * @param signOut - The SDK's LOAD-SAFE sign-out (`useAuth().signOut`), never the raw client method.
 * @param device - Who the command is for, and what it reads from and does to the device.
 * @param device.cook - The cook this sign-out is for (`useAuth().userId`), or `undefined` when not yet known.
 * @param device.isOnline - Whether the device has a connection, read when the command runs (pass TanStack's
 *   `onlineManager.isOnline`, the app's one connection signal). Offline, the command refuses before it delegates
 *   (ADR-0068): Clerk cannot end the session at the server, and the attempt leaves it in its loading state for good.
 * @param device.endDeviceSession - Removes what the device kept for this cook (the editor's drafts and the outbox,
 *   ADR-0057, and their recent searches, owner ruling 2026-10-17), run once the session is proven ended and awaited, so
 *   leaving happens after it. Its failure is not the command's.
 * @throws {SignOutNotVerifiedError} When the device is offline, when the client failed to load, or when the sign-out
 *   resolved WITHOUT ending the session — so the caller reports a failure instead of telling the viewer they left.
 * @throws {SessionSubjectChangedError} When another cook's session is the live one; nobody is signed out.
 * @throws Whatever `signOut` rejects with, unchanged, so a transport failure is not disguised as a no-op.
 * @sideEffect Destroys the viewer's session at the identity provider.
 */
export async function signOutAndVerify(
    client: SignOutVerificationClient,
    signOut: () => Promise<void>,
    device: {
        readonly cook: string | undefined;
        readonly isOnline: () => boolean;
        readonly endDeviceSession?: () => Promise<void>;
    },
): Promise<void> {
    const { cook, isOnline, endDeviceSession } = device;

    if (!isOnline()) {
        throw new SignOutNotVerifiedError('cannot sign out: the device is offline');
    }

    // The awaiter behind a load-safe `signOut` never settles on "error"; fail fast rather than hang (B17).
    if (client.status === 'error') {
        throw new SignOutNotVerifiedError('cannot sign out: the identity client failed to load');
    }

    // ADR-0054: read directly before the sign-out, because the session can change while a caller's earlier step runs.
    const live = liveSubjectOf(client);

    if (cook !== undefined && live !== undefined && live !== cook) {
        throw new SessionSubjectChangedError();
    }

    // `undefined` (not loaded, or a sign-out that has begun) still delegates: the load-safe wrapper waits (ADR-0009).
    if (!(client.loaded && client.session === null)) {
        await signOut();
    }

    // ⚠️ DELIBERATE — ADR-0009. Not defensive noise: a sign-out that resolved without revoking anything is
    // the observed defect, and without this the viewer is told they left while their session is still live.
    if (!client.loaded) {
        throw new SignOutNotVerifiedError(
            `sign-out did not take effect: the identity client is not loaded (status "${client.status}")`,
        );
    }

    if (client.session) {
        throw new SignOutNotVerifiedError(`sign-out did not take effect: session ${client.session.id} is still active`);
    }

    // ADR-0057 / ADR-0054: the cook's device state ends with the session — and only once it is PROVEN ended, or a
    // failed sign-out would leave a cook still signed in with their unsynced work gone. A failed clear does NOT fail
    // the command: the session has ended, and reporting otherwise is the false statement ADR-0009 exists to prevent.
    // The keys it leaves are namespaced to this cook, unreachable by anyone else signed in (the same reading as
    // `observeCook` in `@commise/features-recipes`, which clears them again on web when the cook changes).
    await endDeviceSession?.().catch(() => undefined);
}
