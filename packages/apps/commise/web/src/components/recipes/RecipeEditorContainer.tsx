'use client';

/**
 * Orchestration container for the web one-page recipe editor (UI overhaul slice 7; owner decisions D1, D7, D10): one
 * container for `/recipes/new` and `/recipes/{id}/edit`. It reads what the editor is seeded from — the recipe (edit) and
 * the device draft from the tab's session storage, both suspense reads under `ClientQueryBoundary` — then mounts one
 * editor session keyed on the recipe, so editing another recipe is a fresh editor.
 *
 * The session (`useRecipeEditorSession`, shared with the native screen) binds the editor's lifecycle to its ports; this
 * container adds what only the web has: the router behind the session's navigation port (Publish and Save changes → the
 * recipe, Discard → My recipes), the URL that follows the recipe, and the web leaves (the status poller, the photo
 * uploader). What the page draws is `RecipeEditorView`'s.
 *
 * ⛔ The URL follows a new recipe without a navigation, because a router navigation would remount the page and reseed
 * the editor mid-typing. It stays on the new route: `?draft=` names the recipe's local ref, and once the server has
 * created it, its server id (beside the New recipe press token, `?fresh=`, which keys the subtree: `freshRecipeHref`). The new route, reopened (a reload, Back, Forward), goes to the edit route of a recipe the
 * server holds — named by id, or by a local ref the outbox's journal resolved after the editor had closed — and opens
 * the device draft otherwise (D7). ⛔ The URL is replaced through Next's own shallow-update path
 * (`history.replaceState(null, …)`): passing `history.state` carries Next's `__NA` flag, which makes Next skip its
 * router sync, so it never learned the URL, rewrote it on its next commit, and restored the new-recipe tree under an
 * edit address on Back, where typing created a second recipe. The path never changes, so the tree Next records for the
 * entry is always the tree that renders it.
 *
 * Photos can be added on a new recipe too: a pick waits in the editor's photo session until the first checkpoint (which
 * needs a title) gives the recipe an id. Its bytes cannot live in the device draft (ADR-0057), so × asks before it would
 * lose one, and the finish waits for them (`useEditorPhotos`).
 *
 * @pattern Mediator — the container wires the session's ports (outbox, drafts, navigation) and the web leaves
 * @pattern Adapter — the Next router behind the session's `EditorNavigation` port
 */
import {
    arrivalFromHash,
    editorMessages,
    finishedNoticeOf,
    PRIVATE_REFUSED_PARAM,
    nextEditorOpening,
    useDeviceDraft,
    useRecipeEditorSession,
    useRecipePrivate,
    type DraftStore,
    type EditorNavigation,
    type EditorArrival,
} from '@commise/features-recipes';
import { recipeLoadMessages } from '@commise/features-recipes/detail';
import { cookDraftsOf, RecipeEditorSurface, type CookDrafts } from '@commise/features-recipes/editor';
import type { EditorSeed } from '@commise/features-recipes/hooks';
import { useMessages } from '@commise/i18n/react';
import { useSyncQueue } from '@commise/query/sync';
import { LoadingNotice } from '@commise/ui/loading-notice';
import { useSnackbar } from '@commise/ui/snackbar';
import { useAuth } from '@clerk/nextjs';
import { knownPaidFeaturesOf, paidFeatureStateOf } from '@commise/features-account';
import { recipeQueries } from '@kitchensink/recipe-service-client';
import { useRecipeServiceClient } from '@kitchensink/recipe-service-client/hooks';
import { isLocalRef, outboxMutatorFor } from '@kitchensink/sync';
import { useSuspenseQuery } from '@tanstack/react-query';
import type { Route } from 'next';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type FC } from 'react';

import { env } from '@/config/env';
import { ClientQueryBoundary } from '@/components/app/ClientQueryBoundary';
import { EditorStateFrame } from '@/components/recipes/EditorStateFrame';
import { webDeviceStore } from '@/components/recipes/deviceSession';
import { freshTokenOf, withDraftRef } from '@/components/recipes/freshRecipeHref';
import { opensPasteSheet } from '@/components/recipes/pasteIngredientsHref';
import { RecipeReadError } from '@/components/recipes/RecipeReadError';
import { RecipePhotoUploaderContainer } from '@/components/recipes/RecipePhotoUploaderContainer';
import { useUserProfile } from '@/hooks/useUserProfile';
import { isRecipeRouteId } from '@/lib/recipeRouteId';
import { reportErrorToSentry } from '@/lib/sentryErrorReporter';
import { openFoodInNewTab } from '@/components/foods/foodHref';

/** Props for {@link RecipeEditorContainer}. */
export interface RecipeEditorContainerProps {
    /** The active route locale, for locale-prefixed navigation. */
    readonly locale: string;
    /** The recipe to edit; absent for a new recipe. */
    readonly recipeId?: string;
}

/** The signed-in cook and their draft store, or `undefined` while nobody is signed in. */
function useCookDrafts(): CookDrafts | undefined {
    return cookDraftsOf(webDeviceStore, useAuth().userId);
}

/**
 * The web recipe editor: new or edit.
 *
 * @componentKind orchestration
 */
export const RecipeEditorContainer: FC<RecipeEditorContainerProps> = ({ locale, recipeId }) => {
    const copy = useMessages(recipeLoadMessages);
    const client = useRecipeServiceClient();
    // This opening of the editor, minted OUTSIDE the read boundary: its device-draft read is its own (`useDeviceDraft`).
    const [opening] = useState(nextEditorOpening);
    const loading = (
        <EditorStateFrame>
            <LoadingNotice label={copy.loadingLabel} />
        </EditorStateFrame>
    );

    if (recipeId === undefined) {
        return (
            <ClientQueryBoundary
                loading={null}
                renderError={({ error, resetErrorBoundary }) => (
                    <EditorStateFrame>
                        <RecipeReadError error={error} onRetry={resetErrorBoundary} />
                    </EditorStateFrame>
                )}
            >
                <NewRecipeEditor locale={locale} opening={opening} />
            </ClientQueryBoundary>
        );
    }

    const detail = recipeQueries(client).detail(recipeId);

    return (
        <ClientQueryBoundary
            loading={loading}
            renderError={({ error, resetErrorBoundary }) => (
                <EditorStateFrame>
                    <RecipeReadError error={error} onRetry={resetErrorBoundary} />
                </EditorStateFrame>
            )}
            resetKeys={[recipeId]}
        >
            <StoredRecipeEditor key={recipeId} locale={locale} detail={detail} opening={opening} />
        </ClientQueryBoundary>
    );
};

/**
 * A new recipe, keyed on the New recipe press token (`?fresh=`). Next keeps a page's state across a search-param-only
 * navigation, so a press while this page is open would otherwise keep the draft in front of the cook; a new token
 * remounts the subtree, which re-reads the URL and opens blank.
 *
 * ⛔ Keyed on the token and never on `?draft=`: the editor writes `?draft=` itself as its recipe gets a ref and a server
 * id, and a key on that would remount the editor mid-typing. The editor's URL follow keeps the token, so it is stable.
 */
const NewRecipeEditor: FC<{ readonly locale: string; readonly opening: number }> = ({ locale, opening }) => {
    const fresh = freshTokenOf(useSearchParams());

    return <NewRecipeSeed key={fresh ?? 'unpressed'} locale={locale} opening={opening} />;
};

/** A new recipe: blank, its device draft when the URL names one, or — when the server holds it — its edit route. */
const NewRecipeSeed: FC<{ readonly locale: string; readonly opening: number }> = ({ locale, opening }) => {
    const cook = useCookDrafts();
    const searchParams = useSearchParams();
    // ⛔ Read ONCE: the editor keeps the URL on its recipe through `history.replaceState`, which Next syncs into
    // `useSearchParams`, and a reactive read would re-key the session and reseed the editor mid-typing.
    const [draftRef] = useState(() => searchParams.get('draft') ?? undefined);
    // Home's first-run Paste ingredients opens the new editor at Ingredients with the paste sheet open (§7.5.4).
    const [openPaste] = useState(() => opensPasteSheet(searchParams));

    if (cook === undefined) {
        return null;
    }

    // ⛔ Keyed by the cook as well as the ref: a switch of cook (Clerk multi-session) must remount the editor, so the
    // previous cook's exit checkpoint runs against THEIR ports before the session scope clears their stores. Suspense
    // keeps a subtree's state, so an unkeyed editor resumed the first cook's draft with the second cook's outbox.
    return (
        <DraftDestination
            key={`${cook.subject}:${draftRef ?? 'new'}`}
            locale={locale}
            cook={cook}
            draftRef={draftRef}
            opening={opening}
            openPaste={openPaste}
        />
    );
};

/** Where a `?draft=` ref leads: the recipe the server holds, or the device draft (a suspense read of the journal). */
const DraftDestination: FC<{
    readonly locale: string;
    readonly cook: CookDrafts;
    readonly draftRef: string | undefined;
    readonly opening: number;
    readonly openPaste: boolean;
}> = ({ locale, cook, draftRef, opening, openPaste }) => {
    const stored = useStoredRecipeOf({ subject: cook.subject, ref: draftRef, opening });

    if (stored !== undefined) {
        return <OpenStoredRecipe locale={locale} recipeId={stored} />;
    }

    return (
        <SeededEditor
            locale={locale}
            mode="create"
            cook={cook}
            draftRef={draftRef !== undefined && isLocalRef(draftRef) ? draftRef : undefined}
            opening={opening}
            openPaste={openPaste}
        />
    );
};

/**
 * The server id a `?draft=` ref names: the ref itself when it is a recipe id, or what the outbox's journal resolved a
 * local ref to (the editor closed before its create answered, and the outbox's observer moved the draft to the id).
 * Read from the journal, not `useSyncQueue().resolutionOf`, which mirrors it only once the provider's own read lands.
 *
 * @sideEffect Reads the outbox journal once per opening of the editor.
 */
function useStoredRecipeOf(read: {
    readonly subject: string;
    readonly ref: string | undefined;
    readonly opening: number;
}): string | undefined {
    const { subject, ref, opening } = read;
    const { data } = useSuspenseQuery({
        queryKey: ['editor', 'draftDestination', subject, ref ?? null, opening],
        // TanStack refuses `undefined` data, so "a new recipe" is `null` here.
        queryFn: async (): Promise<string | null> => {
            if (ref === undefined) {
                return null;
            }

            if (!isLocalRef(ref)) {
                return isRecipeRouteId(ref) ? ref : null;
            }

            const log = await outboxMutatorFor(webDeviceStore, subject)
                .read()
                .catch(() => undefined);

            return log?.resolutions[ref] ?? null;
        },
        // A device read, never paused offline, read fresh for each opening.
        networkMode: 'always',
        staleTime: Number.POSITIVE_INFINITY,
        gcTime: 0,
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
    });

    return data ?? undefined;
}

/** The server holds this recipe: open its edit route in place of the new-recipe entry. @sideEffect Navigates. */
const OpenStoredRecipe: FC<{ readonly locale: string; readonly recipeId: string }> = ({ locale, recipeId }) => {
    const router = useRouter();

    useEffect(() => {
        router.replace(`/${locale}/recipes/${recipeId}/edit${window.location.hash}` as Route);
    }, [router, locale, recipeId]);

    return null;
};

/** An existing recipe, once read, with its device draft. */
const StoredRecipeEditor: FC<{
    readonly locale: string;
    readonly detail: ReturnType<ReturnType<typeof recipeQueries>['detail']>;
    readonly opening: number;
}> = ({ locale, detail, opening }) => {
    const cook = useCookDrafts();
    const { data: recipe } = useSuspenseQuery(detail);

    if (cook === undefined) {
        return null;
    }

    // Keyed by the cook, for `NewRecipeEditor`'s reason.
    return (
        <SeededEditor
            key={cook.subject}
            locale={locale}
            mode="edit"
            cook={cook}
            recipe={recipe}
            draftRef={recipe.id}
            opening={opening}
            openPaste={false}
        />
    );
};

/** Props for {@link SeededEditor}. */
interface SeededEditorProps {
    readonly locale: string;
    readonly mode: 'create' | 'edit';
    readonly cook: CookDrafts;
    /** The settled recipe (edit); absent for a new recipe. */
    readonly recipe?: EditorSeed['recipe'];
    /** The ref the device draft is kept under, or `undefined` for a blank new recipe. */
    readonly draftRef: string | undefined;
    readonly opening: number;
    readonly openPaste: boolean;
}

/** The device draft, read (a suspense read under the same boundary), then the session over it. */
const SeededEditor: FC<SeededEditorProps> = ({ recipe, draftRef, opening, cook, ...session }) => {
    const memento = useDeviceDraft({ drafts: cook.drafts, subject: cook.subject, ref: draftRef, opening });
    const seed: EditorSeed = {
        ...(recipe === undefined ? {} : { recipe }),
        ...(memento === undefined ? {} : { memento }),
    };

    return <RecipeEditorSession {...session} drafts={cook.drafts} seed={seed} />;
};

/** Props for {@link RecipeEditorSession}. */
interface RecipeEditorSessionProps {
    readonly locale: string;
    readonly mode: 'create' | 'edit';
    readonly drafts: DraftStore;
    readonly seed: EditorSeed;
    /** Open Paste a list at once (Home's first-run Paste ingredients). */
    readonly openPaste: boolean;
}

/**
 * Keep a new recipe's URL on the recipe the editor holds — its local ref, then its server id — without a navigation,
 * through Next's own shallow-update path (`null` state, so Next syncs its router to it). Never for a stored recipe: its
 * edit route already names it.
 *
 * ⛔ Only while the URL is still the new route's. Browser Back or a link moves the URL before the editor unmounts, and
 * the exit checkpoint the unmount runs mints the ref (and its create's answer adopts the id) after that: following it
 * then overwrote the URL of the page the cook had gone to.
 *
 * @sideEffect Replaces the history entry.
 */
function replaceUrlFor(locale: string, ref: string): void {
    if (!window.location.pathname.endsWith(`/${locale}/recipes/new`)) {
        return;
    }

    // Relative: only the query changes, so the path (and a preview's base path, ADR-0033) is kept as it is.
    window.history.replaceState(null, '', `${withDraftRef(window.location.search, ref)}${window.location.hash}`);
}

/** The editor over its seed. */
const RecipeEditorSession: FC<RecipeEditorSessionProps> = ({ locale, mode, drafts, seed, openPaste }) => {
    const router = useRouter();
    const snackbar = useSnackbar();
    const editorCopy = useMessages(editorMessages);
    const queue = useSyncQueue();
    const profile = useUserProfile();
    const paidFeatures = paidFeatureStateOf(profile);
    // What a WRITE may rely on: the profile's own answer, never the display's fail-closed `hidden` (review B1).
    const knownPaidFeatures = knownPaidFeaturesOf(profile);
    // ADR-0073: which rule the recipe's Private is under, where the cook stands on private slots (the server's read), and
    // the refusal that is KNOWN - what the session must not send.
    // Only `standing` and `refusal` are read from this. The Private RULE the surface uses follows the DRAFT's source
    // (`source.privateRule`, ADR-0089), not the stored kind passed here.
    const recipePrivate = useRecipePrivate({
        sourceType: seed.recipe?.sourceType,
        sourceKind: seed.recipe?.sourceKind ?? null,
        knownPaidFeatures,
    });
    const [arrival] = useState<EditorArrival | undefined>(() => arrivalFromHash(window.location.hash));
    const arrivedAtLine = arrival?.line !== undefined;
    // A line address names the version the keys were read at; once the editor has used it, a reload after a save would
    // name a version that is gone ("couldn't find that ingredient"), so the hash falls back to its section. The history
    // entry is an external system, hence the effect; `null` state keeps Next in sync (see the header).
    useEffect(() => {
        if (arrivedAtLine) {
            window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#ingredients`);
        }
    }, [arrivedAtLine]);
    // The session's navigation port, on the Next router.
    const navigation: EditorNavigation = {
        // E8: the one snackbar host outlives this page, so how the editor finished is said before the push. Only a
        // refused Private rides to the recipe page, which says it inline.
        finished: (recipeId, finish) => {
            snackbar.show({ message: finishedNoticeOf(finish, editorCopy) });
            const refusal =
                finish.privateRefused === undefined ? '' : `?${PRIVATE_REFUSED_PARAM}=${finish.privateRefused}`;
            router.push(`/${locale}/recipes/${recipeId}${refusal}` as Route);
        },
        leftForRecipe: (recipeId) => router.push(`/${locale}/recipes/${recipeId}` as Route),
        discarded: () => router.push(`/${locale}/recipes` as Route),
    };
    const session = useRecipeEditorSession({
        seed,
        locale,
        keep: 'tabSession',
        port: queue,
        drafts,
        navigation,
        reportError: reportErrorToSentry,
        ...(mode === 'create' ? { onRecipeRef: (ref: string) => replaceUrlFor(locale, ref) } : {}),
        openPaste,
        privateRefusal: recipePrivate.refusal,
    });

    return (
        <RecipeEditorSurface
            session={session}
            seed={seed}
            mode={mode}
            keep="tabSession"
            paidFeatures={paidFeatures}
            knownPaidFeatures={knownPaidFeatures}
            slotStanding={recipePrivate.standing}
            renderPhotos={(target) => <RecipePhotoUploaderContainer {...target} />}
            {...(arrival === undefined ? {} : { arrival })}
            onClose={() => {
                const id = session.editor.recipeId;

                router.push((id === undefined ? `/${locale}/recipes` : `/${locale}/recipes/${id}`) as Route);
            }}
            onOpenMyRecipes={() => router.push(`/${locale}/recipes` as Route)}
            // The page asks before × or "My recipes" would lose a photo not uploaded yet; closing the tab is asked about by
            // the unload guard, and the browser's own Back cannot be held.
            leaveAsk="inPage"
            {...(env.NEXT_PUBLIC_SUPPORT_URL === undefined ? {} : { supportAddress: env.NEXT_PUBLIC_SUPPORT_URL })}
            // A new tab, so the draft stays where the cook left it (private foods spec D5, D6).
            onOpenFood={(foodId) => {
                openFoodInNewTab(locale, foodId);
            }}
        />
    );
};
