'use client';

/**
 * Client provider tree for the recipe feature: a TanStack Query `QueryClientProvider` plus the
 * `RecipeServiceProvider` that hands a configured `RecipeServiceClient` to every recipe hook
 * (`useRecipes`, `useRecipe`, …). Mounted once inside `[locale]/layout.tsx` (within `ClerkProvider`, so
 * `useAuth` has its context), so all recipe routes share one query cache and one authenticated client.
 *
 * The client's base origin is injected from `NEXT_PUBLIC_API_URL` (never hardcoded — CODING_STANDARDS
 * §12), defaulting to the local identity/recipe API for `npm run dev`. Its bearer token is minted per
 * request from Clerk's session (`useAuth().getToken`, which waits for clerk-js to load). A client retry of the
 * first-token identity-sync race (`forceRefresh`) maps to Clerk's `skipCache`.
 *
 * ⚠️ DELIBERATE — ADR-0054. Both clients are built per COOK: the memo is keyed on `userId`, and each client's token goes
 * through `subjectBoundToken`, which mints only for the cook the client was built for. Clerk's `getToken` keeps one
 * identity for the provider's life (a `useCallback` on the `IsomorphicClerk` instance `ClerkProvider` holds in a ref),
 * so keying on it alone kept one client across a change of cook, and that client read the new cook's token at send time.
 *
 * ⚠️ It renders only `children`, which is the canonical render-leaf tell — and it is ORCHESTRATION
 * anyway. What it renders is not the point; what it CONSTRUCTS is. Every recipe read and write in the
 * subtree runs against the query cache and the authenticated client built here, so this is where the
 * feature's data capability is decided, and a second `QueryClient` mounted alongside would silently split
 * the cache.
 *
 * @pattern Composition root (Facade) over the recipe subtree's query cache and token-minting client — a leaf
 *     asks for neither, and the enforced provider order lives in one place rather than in every caller.
 */
import { useAuth, useClerk } from '@clerk/nextjs';
import { TimerProvider } from '@commise/features-cooking/web';
import { useDeviceSessionScope } from '@commise/features-recipes';
import { RecipeServicesTree, useRecipeServiceClients } from '@commise/features-recipes/session';
import { createAppQueryClient } from '@commise/query';
import { QueryClientProvider } from '@tanstack/react-query';

import { offlineNoticeMessages } from '@commise/features-core/offline';
import { useMessages } from '@commise/i18n/react';
import { OfflineReadNoticeProvider } from '@commise/query/offline';
import { recipeSender } from '@commise/query/recipe-sender';
import { useQuerySessionScope } from '@commise/query/session-scope';
import { RecipeWriteCacheObserver } from '@commise/query/recipe-write-cache';
import { SyncProvider, useSyncQueue } from '@commise/query/sync';
import { OfflineReadSlot } from '@commise/ui/offline-notice';
import { SnackbarHost } from '@commise/ui/snackbar';
import { useCallback, useMemo, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { webMessages } from '@/i18n/messages';
import { webDeviceStore } from '@/components/recipes/deviceSession';
import { webCookingHintRecord } from '@/components/recipes/cookingHintRecord';
import { webKeptSessionStore } from '@/components/recipes/keptSessionStore';
import { useAlarmSoundOfCook } from '@/components/recipes/useAlarmSoundOfCook';
import { webRecentSearchStore } from '@/lib/recentSearchStore';
import { FOOD_SERVICE_BASE_URL } from '@/lib/foodServiceConfig';
import { reportErrorToSentry } from '@/lib/sentryErrorReporter';
import { RECIPE_SERVICE_BASE_URL } from '@/lib/recipeServiceConfig';

/**
 * Provide the recipe query client + service client to the subtree.
 *
 * @param props - The subtree to wrap.
 * @returns The provider tree wrapping `children`.
 * @componentKind orchestration
 */
export function RecipeProviders({ children }: { readonly children: ReactNode }): ReactElement {
    const offline = useMessages(offlineNoticeMessages);
    const { chrome } = useMessages(webMessages).home;
    const { getToken, userId } = useAuth();
    const alarmSound = useAlarmSoundOfCook(userId);
    // The one `IsomorphicClerk` for the provider's life: the token proxy reads its LIVE session on every mint.
    const clerk = useClerk();

    // ⛔ `createAppQueryClient`, never a bare `new QueryClient()`. A bare client takes TanStack's default
    // `retry: 3` with exponential backoff and applies it to EVERY failure, including a `404` — so a cook
    // following a dead or deleted recipe link waited ~7s on backoff while the API absorbed four requests to
    // say "no". The factory carries the shared policy: a 4xx cannot succeed on repeat and is not retried,
    // while 5xx and transport failures still are. It lives in `@commise/query` because mobile's
    // `AppProviders` mounts the same decision, and two copies would agree only by inspection.
    const [queryClient] = useState(createAppQueryClient);
    // ⚠️ DELIBERATE — ADR-0054. The cache ends with the cook's session. A sign-out here also reloads the document, which
    // would hide a missing boundary, but a cook change without a reload (Clerk multi-session) would not.
    useQuerySessionScope(queryClient, userId ?? undefined);
    // ADR-0057, owner D7: the cook's editor drafts and unsent saves end with their session, however it ends — our own
    // sign-out, another tab's, an expiry or revocation, the UserButton, or a switch of cook. Fed Clerk's raw `userId`, so
    // the loading `undefined` is told apart from a signed-out `null`.
    useDeviceSessionScope(webDeviceStore, userId, webRecentSearchStore, webKeptSessionStore);
    // The one Clerk session-token resolver both clients use, so recipe and food authenticate the same way. A missing
    // `getToken` (SSR / pre-hydration) is "no token": the shared hook sends nothing for it rather than an empty bearer.
    const mint = useCallback(
        async (forceRefresh: boolean): Promise<string | null> =>
            typeof getToken === 'function' ? getToken({ skipCache: forceRefresh }) : null,
        [getToken],
    );
    // ⚠️ DELIBERATE — ADR-0054. Both clients per cook, and one bound mint between them. Plan 002 S5: foods and their
    // variants are read from food-service directly, at its own origin.
    const clients = useRecipeServiceClients({
        userId: userId ?? undefined,
        clerk,
        mint,
        recipeBaseUrl: RECIPE_SERVICE_BASE_URL,
        foodBaseUrl: FOOD_SERVICE_BASE_URL,
    });

    // The sender reads the client per call, so a new cook's sender sends with the new cook's client. A drain already
    // running holds the previous sender, whose client refuses to mint for the new cook (ADR-0054).
    const send = useMemo(() => recipeSender(() => clients.recipe), [clients]);

    return (
        <QueryClientProvider client={queryClient}>
            {/* ⛔ MOUNTED IMMEDIATELY INSIDE THE QUERY CLIENT PROVIDER, structurally rather than
                conveniently. `OfflineReadNoticeProvider`'s default is the identity function, so a
                `QueryBoundary` that escaped this provider degrades SILENTLY back to a skeleton and could
                never report itself. Co-mounting makes "has a query client" imply "has offline copy", and a
                boundary outside the client provider already fails loudly for the missing client. */}
            <OfflineReadNoticeProvider renderOffline={() => <OfflineReadSlot message={offline.readOffline} />}>
                {/* ⛔ THE QUEUE WRAPS THE SERVICE PROVIDER, not the other way round: a queued write outlives
                    the screen that made it, so its owner must sit above every feature. `subject` namespaces
                    the queue per user — a queue keyed by nothing is a cross-account read the first time a
                    second person signs in on one device.

                    ⛔ A REAL `userId` OR ABSENT — NEVER A PLACEHOLDER. This read
                    `subject={userId ?? 'anonymous'}`, which is the very thing the paragraph above forbids:
                    one shared queue for every signed-out visitor. Web's store is volatile, so nothing
                    survived a reload to leak — but "it happens to be inert here" is not a reason to write
                    the unsafe form. That invariant is what survived; the GATE it was first written as did
                    not, for the reason below.

                    ⛔ MOUNTED UNCONDITIONALLY, AND THE ABSENT-USER CASE LIVES IN `SyncProvider`. Gating this
                    with `{userId ? <SyncProvider…> : <>…</>}` changes the ELEMENT TYPE at this position, so
                    React unmounted and REMOUNTED the whole subtree the moment Clerk resolved a user —
                    wiping the recipe editor mid-flow. Six Playwright shards that passed on the previous
                    commit failed on it. A conditional here cannot be made safe; there must not be one.

                    ⛔ `SyncNoticeHost` IS NOT MOUNTED HERE (P5, build spec §3.8). It renders an in-flow block, and this
                    provider wraps the whole document above the shell, so a notice here pushed the sidebar down with
                    the page. `AppShell` mounts it at the top of `<main>`, which is inside this provider, so it still
                    reads the queue and still gets the signed-out half. The cost: a page without the shell (sign-in,
                    sign-up) shows no connectivity notice. */}
                <SyncProvider
                    subject={userId ?? undefined}
                    send={send}
                    store={webDeviceStore}
                    onFault={reportErrorToSentry}
                >
                    {/* Slice 7: the outbox's recipe writes reach the cache, and the editor's device draft, whether or
                        not the editor that queued them is still open. */}
                    <RecipeWriteCacheObserver />
                    <RecipeServicesTree
                        clients={clients}
                        store={webDeviceStore}
                        kept={webKeptSessionStore}
                        subject={userId}
                        useQueue={useSyncQueue}
                    >
                        {/* S3a.U3: the cook's timers outlive every route and end with the cook, so they are mounted
                            here, above every screen, and fed the same raw `userId` as the device session scope. */}
                        <TimerProvider
                            subject={userId}
                            kept={webKeptSessionStore}
                            sound={alarmSound}
                            hint={webCookingHintRecord}
                        >
                            {/* U7a: the app's ONE snackbar host, above every page, so a snackbar and its Undo outlive
                                a page change. Fed the same raw `userId`, so a sign-out or a change of cook closes the
                                snackbar showing (a recipe's name must never reach the next person at the screen). It
                                is innermost, so the screens below it can ask for a snackbar. */}
                            <SnackbarHost label={chrome.notificationsLabel} subject={userId}>
                                {children}
                            </SnackbarHost>
                        </TimerProvider>
                    </RecipeServicesTree>
                </SyncProvider>
            </OfflineReadNoticeProvider>
        </QueryClientProvider>
    );
}
