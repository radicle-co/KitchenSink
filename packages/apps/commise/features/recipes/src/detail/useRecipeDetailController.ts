'use client';

/**
 * @module @commise/features-recipes/detail — `useRecipeDetailController`: everything the recipe page DECIDES and DOES, for
 * both apps. The web container and the mobile screen each held ~110 lines of it (the Private gate, the make-public
 * confirm, the visibility notice, ownership and clone, the ⋯ menu, the rating block, the three owner dialogs), and the two
 * had drifted. What stays in an app is what is truly its own: the read, the layout, the router and the transport of a
 * finished-editor refusal.
 *
 * The viewer is one fact with one rule on both platforms (owner ruling 2026-10-16): the signed session claim's
 * `external_id`, else the profile's `user.id` ({@link viewerIdOf}). With a claim in hand the body does not wait for the
 * profile; the paid features still come from the profile alone, so Make private appears when it lands.
 *
 * ⛔ The READ is the host's: this package does not depend on `@commise/query`, so the failed-refresh notices stay beside
 * the query in the app and are handed to the view directly.
 *
 * @pattern Humble Object — the hook holds every decision so the two thin shells only draw; Ports — the host supplies the
 *     profile read, the session claims and a navigation port (`RecipeDetailNav`) instead of this module importing a router.
 */
import { knownPaidFeaturesOf, paidFeatureStateOf, type ProfileQueryState } from '@commise/features-account';
import type { ErrorReporter } from '@commise/features-core';
import { useLocale, useMessages } from '@commise/i18n/react';
import type { ActionMenuItem, ActionMenuProps } from '@commise/ui/action-menu';
import { countCookableSteps, isCookable } from '@kitchensink/cooking-core';
import {
    RecipeVisibility,
    canClone,
    isOwner,
    makeViewer,
    sourceLockOf,
    type RecipeDetail,
} from '@kitchensink/recipe-core';
import {
    isPrivateFoodsOnPublicRecipeError,
    isSourceLockedError,
    recipeServiceKeys,
} from '@kitchensink/recipe-service-client';
import {
    useCloneRecipe,
    useDeleteRecipe,
    useDeleteRecipeRating,
    useSetRecipeRating,
    useSetRecipeVisibility,
} from '@kitchensink/recipe-service-client/hooks';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { recipeActionMessages } from '../actions/messages.js';
import { invalidVisibilityReasonOf } from '../actions/privateGate.js';
import { recipeMakePublicConsequence } from '../actions/recipePrivateGate.js';
import { publicRefusalOfStored } from '../actions/publicRefusal.js';
import { useGatedPrivate } from '../actions/useGatedPrivate.js';
import { useMakePublicConfirm } from '../actions/useMakePublicConfirm.js';
import { useRecipePrivate } from '../actions/useRecipePrivate.js';
import { publicWordingOf, type StatementSheetState } from '../actions/sourceStatement.js';
import { useServerRefusedPrivate } from '../actions/useServerRefusedPrivate.js';
import { useStatementSheet } from '../actions/useStatementSheet.js';
import { visibilityNoticeOf, type VisibilityNotice } from '../actions/visibilityNotice.js';
import { editorMessages } from '../editor/messages.js';
import { chipOf } from '../recipeState/chipOf.js';
import { refusedLinesOf } from '../editor/refusedLinesOf.js';
import { useLeaveWhenClosed } from '../hooks/useLeaveWhenClosed.js';
import { ratingModeFor } from '../rating/model.js';
import { detailMenuOf, type DetailMenuItem } from './detailMenu.js';
import type { RecipeDetailDialogsProps } from './RecipeDetailDialogs.js';
import type { RecipeDetailRatingProps } from './RecipeDetailRating.js';
import { useCookMarks } from './useCookMarks.js';
import { useStandingAnnouncement } from './useStandingAnnouncement.js';
import {
    claimedViewerIdOf,
    primaryOf,
    ratingErrorKindOf,
    viewerIdOf,
    viewerKnown,
} from './useRecipeDetailController.model.js';

/** The slice of the viewer's profile read the controller uses: the state the paid-feature adapters read, plus the id. */
export interface RecipeDetailProfile extends ProfileQueryState {
    /** Whether the first read is in flight. `false` for a signed-out viewer, whose query is disabled. */
    readonly isLoading: boolean;
}

/** Where the page goes. Each app supplies its own: a router push on web, a navigator callback on mobile. */
export interface RecipeDetailNav {
    /** Open the version history. Offered to the owner only. */
    readonly onVersions: () => void;
    /** A copy was made: open it (in the editor — a copy needs a real edit before it can be published, FR-005b). */
    readonly onCloned: (createdId: string) => void;
    /** The recipe was deleted: leave. How the cook is told (an address flag, a snackbar) is the app's. */
    readonly onDeleted: () => void;
    /** Open a food's page (the make-public refusal's Open food). Absent when the app has none. */
    readonly onOpenFood?: (foodId: string) => void;
}

/** Input to {@link useRecipeDetailController}. */
export interface RecipeDetailControllerInput {
    /** The recipe id of the route; the marks, the mutations and the refusal are keyed on it. */
    readonly id: string;
    /** The settled recipe. */
    readonly recipe: RecipeDetail;
    /** The signed session claims (untyped). */
    readonly sessionClaims: unknown;
    /** The viewer's profile read. */
    readonly profile: RecipeDetailProfile;
    /** Whether the finished editor's withheld-Private claim stands for THIS recipe (the app's transport decides). */
    readonly finishRefused: boolean;
    /** The route handed a withheld-Private claim that has not been seen yet (mobile). */
    readonly refusalArrived?: boolean;
    /** Called once the BODY has mounted with a claim waiting, never while the skeleton shows. */
    readonly onFinishRefusalSeen?: () => void;
    readonly nav: RecipeDetailNav;
    /**
     * A write of this recipe is on the wire (the host's `SyncQueue.entityInFlight`): Delete is unavailable until it
     * settles (owner ruling 2026-10-17, "Don't allow users to delete while saving"). REQUIRED, so a host cannot forget it.
     * The host reads it; this package does not depend on `@commise/query`.
     */
    readonly saving: boolean;
    /**
     * Whether the device is offline (`@commise/query`'s `useIsOffline`, which this package may not import). Make public needs
     * the server, so it is unavailable, with its reason, while this is `true`. REQUIRED, so a host cannot forget it.
     */
    readonly offline: boolean;
    /**
     * Where a failure that is the client's own bug goes: a Public confirmation the server says it never got, or a
     * "from another person" write sent as Public. The cook sees the generic failure; the bug is reported.
     */
    readonly reportError: ErrorReporter;
}

/** What the controller hands the shells. */
export interface RecipeDetailController {
    /** Whether the page knows who is looking. While `false` the shell draws its skeleton, not the body. */
    readonly ready: boolean;
    readonly viewerIsOwner: boolean;
    /**
     * What the slot under the rating and visibility line says, when it says anything (§6.4): a `moment` (a refusal or a failed
     * write: assertive, danger) or the `standing` reason a private recipe stays private (muted, never a live region).
     */
    readonly visibilityNotice: VisibilityNotice | undefined;
    /**
     * The standing line, for a SCREEN READER only, in the render where the reason first appears after the cook's answer
     * (board P6, KTD-6). `undefined` on a page that opens with the line, and for a change from one reason to another. The host
     * mounts a polite hidden live region empty and fills it with this.
     */
    readonly visibilityAnnouncement: string | undefined;
    /** The action row's primary. */
    readonly primary: 'edit' | 'saveCopy' | undefined;
    /**
     * Whether Start cooking is offered: the core's one rule over the recipe's status and step count, the
     * same for the owner and for another cook. The page draws the control from `onStartCooking`, which each app binds.
     */
    readonly canStartCooking: boolean;
    /** Save a copy: whether it is in flight, and the command. */
    readonly clone: { readonly pending: boolean; readonly run: () => void };
    /** The ⋯ menu's props (the shell adds `appearance`), or `undefined` when it has nothing to offer. */
    readonly menu: Omit<ActionMenuProps, 'appearance'> | undefined;
    /** For `RecipeDetailRating`. */
    readonly rating: RecipeDetailRatingProps;
    /** For `RecipeDetailDialogs`. */
    readonly dialogs: RecipeDetailDialogsProps;
}

/**
 * The recipe-page sheet's write status: busy while the write is in flight, failed after a generic failure. Pure.
 *
 * @param pending - Whether the visibility write is in flight.
 * @param failed - Whether the last write failed for a reason the sheet shows as a generic error.
 * @returns The sheet's status.
 */
function sheetStatusOf(pending: boolean, failed: boolean): StatementSheetState['status'] {
    if (pending) {
        return 'busy';
    }

    return failed ? 'failed' : 'idle';
}

/**
 * The recipe page's controller.
 *
 * @param input - The recipe, the viewer's identity signals, the finish-refusal claim and the navigation port.
 * @returns The decided page: what to draw and the commands behind it.
 * @sideEffect Calls `onFinishRefusalSeen` once the body has mounted with a claim waiting; mutates through the recipe
 *     service hooks.
 */
export function useRecipeDetailController(input: RecipeDetailControllerInput): RecipeDetailController {
    const {
        id,
        recipe,
        sessionClaims,
        profile,
        finishRefused,
        refusalArrived,
        onFinishRefusalSeen,
        nav,
        saving,
        offline,
        reportError,
    } = input;
    const {
        detailActions,
        moreMenu,
        visibility: visibilityCopy,
        publicRefusal: refusalLines,
    } = useMessages(recipeActionMessages);
    const { source: sourceCopy } = useMessages(editorMessages);
    const locale = useLocale();
    const deleteRecipe = useDeleteRecipe();
    const setVisibility = useSetRecipeVisibility();
    const queryClient = useQueryClient();
    const cloneRecipe = useCloneRecipe();
    const setRating = useSetRecipeRating();
    const deleteRating = useDeleteRecipeRating();
    // The view binds the cook's marks itself; the ⋯ menu reads the same marks to offer Clear checks.
    const marks = useCookMarks(id, recipe.ingredients);
    const [deleteOpen, setDeleteOpen] = useState(false);
    // The delete's success closes the dialog; the screen is left only once that close has committed.
    useLeaveWhenClosed(deleteRecipe.isSuccess, deleteOpen, nav.onDeleted);

    const viewerId = viewerIdOf(claimedViewerIdOf(sessionClaims), profile.data?.user.id);
    const ready = viewerKnown(viewerId, profile.isLoading);

    // §6.4: tell the route its claim was seen, once the body is on screen. The effect runs after the commit that mounts
    // the body, so the live region exists, empty, before the route's answer fills it. Never during the skeleton.
    useEffect(() => {
        if (ready && refusalArrived === true) {
            onFinishRefusalSeen?.();
        }
    }, [ready, refusalArrived, onFinishRefusalSeen]);

    // Plan 2026-10-14-009 D14: whether Make private is offered, and whether it applies or opens the Premium sheet, is
    // decided in ONE place, `useGatedPrivate`, from the viewer's paid features alone (owner ruling 2026-10-13).
    //
    // ADR-0073: for a recipe the cook wrote (or a book or paid-site one) Private is a slot, not a Premium feature; the
    // paid features still decide an imported public-web recipe. The slot count is a DISPLAY fact, so a Make private with
    // every slot used is still SENT (`whenFull`) and the server's `PRIVATE_SLOTS_FULL` says no (`useServerRefusedPrivate`).
    const knownPaidFeatures = knownPaidFeaturesOf(profile);
    const recipePrivate = useRecipePrivate({
        sourceType: recipe.sourceType,
        sourceKind: recipe.sourceKind ?? null,
        knownPaidFeatures,
    });
    const sendPrivate = (): void => setVisibility.mutate({ id, visibility: RecipeVisibility.PRIVATE });
    const privateGate = useGatedPrivate({
        facts: { rule: recipePrivate.rule, standing: recipePrivate.standing, state: paidFeatureStateOf(profile) },
        saved: recipe.visibility,
        apply: sendPrivate,
        whenFull: sendPrivate,
    });
    // Q5 (UX SPECIFY 2026-10-15): a downgraded owner confirms Make public first; the confirm stays up, busy, while the
    // change is in flight, and says a failure inside itself.
    const serverRefusedPrivate = useServerRefusedPrivate(id, knownPaidFeatures);
    const knownStanding = recipePrivate.standing;
    // The confirm's words say what is KNOWN, and public is never final: it frees a slot, or (an imported public-web recipe,
    // upsell only) Premium is needed to return.
    // F3: a Make public the server refused because a line uses a food only the cook can see. It is its own sheet with the lines
    // named, never the confirm's generic "try again".
    const refusedFoods = isPrivateFoodsOnPublicRecipeError(setVisibility.error) ? setVisibility.error.lines : undefined;
    // ADR-0095: WHY the server refused a visibility. Each reason is answered once, below.
    const refusalReason = invalidVisibilityReasonOf(setVisibility.error);
    // A failure with its own answer (the sheet opens, the recipe is held) is not the generic failure.
    // A change to a confirmed source (another device confirmed first) is said inside the sheet, with the answers redrawn.
    const lockRefused = isSourceLockedError(setVisibility.error);
    const genericFailure =
        setVisibility.error !== null &&
        refusedFoods === undefined &&
        !lockRefused &&
        refusalReason !== 'STATEMENT_REQUIRED' &&
        refusalReason !== 'SOURCE_CONFLICT';

    // The cook is asked what the recipe is, and the answer is ONE write: "I wrote this" with Public, a third-party answer with
    // Private. It carries no separate confirmation: the statement is the confirmation.
    const [statementOpen, setStatementOpen] = useState(false);

    const openStatement = (): void => {
        sheet.reset();
        setStatementOpen(true);
    };

    // The refusal moves the state in the handler that met it; which dialog is open is never derived from the transient error.
    const afterRefusal = (error: unknown): void => {
        const reason = invalidVisibilityReasonOf(error);

        if (reason === 'STATEMENT_REQUIRED') {
            makePublic.dialog.onKeep();
            openStatement();
        } else if (reason === 'SOURCE_CONFLICT') {
            makePublic.dialog.onKeep();
            // The recipe is held: read it again, so its own `publicNeedsCheck` says so and the menu stops offering Public.
            void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.recipe(id) });
        } else if (isSourceLockedError(error)) {
            // Read the recipe again: its confirmed fact now says which answers the sheet may still offer.
            void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.recipe(id) });
        } else if (reason === 'PUBLIC_CONFIRMATION_REQUIRED' || reason === 'FROM_PERSON_PRIVATE_ONLY') {
            reportError(error, { operation: 'recipeVisibility', reason });
        }
    };

    // A confirmed "I wrote this" can take no web page and no person (ADR-0100): the sheet offers only what the server accepts.
    const ownConfirmed =
        sourceLockOf({
            sourceType: recipe.sourceType,
            sourceKind: recipe.sourceKind ?? null,
            statementKind: recipe.statementKind ?? null,
            clonedFromId: recipe.clonedFromId,
            sourceConfirmed: recipe.sourceConfirmed === true,
        }) === 'downgradeOnly';
    const sheetSurface = ownConfirmed ? 'recipePageOwn' : 'recipePage';
    const sheet = useStatementSheet({
        locale,
        surface: sheetSurface,
        recipeConfirmed: recipe.sourceConfirmed === true,
        onAnswer: (write) =>
            setVisibility.mutate(
                {
                    id,
                    visibility: write.visibility,
                    ...(write.statement === undefined ? {} : { extras: { statement: write.statement } }),
                },
                { onSuccess: () => setStatementOpen(false), onError: afterRefusal },
            ),
    });

    // Making a recipe public ALWAYS asks (ADR-0095): the passive line the confirmation records is on screen when the cook
    // confirms. With nothing to free, the dialog's body is that line.
    const freesASlot =
        recipeMakePublicConsequence(
            { rule: recipePrivate.rule, standing: recipePrivate.standing, state: knownPaidFeatures ?? 'loading' },
            recipe.visibility,
        ) === 'frees';
    const makePublic = useMakePublicConfirm({
        consequence: freesASlot ? 'frees' : 'confirm',
        fallback: 'confirm',
        apply: (done) =>
            setVisibility.mutate(
                {
                    id,
                    visibility: RecipeVisibility.PUBLIC,
                    extras: { publicConfirmation: publicWordingOf(locale) },
                },
                { onSuccess: done, onError: afterRefusal },
            ),
    });
    // A refusal that opens the sheet or holds the recipe closes the confirm that met it.
    const confirmOpen = makePublic.dialog.open;
    const held = recipe.publicNeedsCheck === true || refusalReason === 'SOURCE_CONFLICT';

    // P4: ONE Viewer value object feeds every gate below through the shared policy predicates (D7).
    const viewer = makeViewer({ id: viewerId });
    const viewerIsOwner = isOwner(recipe, viewer);
    const isPublic = recipe.visibility === RecipeVisibility.PUBLIC;
    // ONE function says why this recipe cannot be public (board P6): the menu below, the slot, and the editor's Public card all read it.
    const standing = publicRefusalOfStored(recipe, held);
    // §6.4: ONE slot under the rating and visibility line says every refusal of a Private, the generic failure, and why a
    // private recipe stays private. The make-public confirm says its own failure inside itself, so it is not said twice.
    const visibilityNotice = visibilityNoticeOf(
        {
            viewerIsOwner,
            isPublic,
            serverRefusal: serverRefusedPrivate?.reason,
            finishRefused,
            knownRefusal: recipePrivate.refusal,
            writeFailed: genericFailure && !confirmOpen && !statementOpen,
            standing,
            chip: chipOf(recipe),
            hiddenReason: recipe.hiddenReason,
            // The number is the SERVER's: the 403's own `limit`, else the standing it last answered.
            slotLimit:
                serverRefusedPrivate?.slotLimit ?? (knownStanding.kind === 'full' ? knownStanding.limit : undefined),
        },
        { ...visibilityCopy, publicRefusal: refusalLines },
    );

    // KTD-6: the reason the owner's private recipe shows, said once (`useStandingAnnouncement`).
    const announcement = useStandingAnnouncement(ready, viewerIsOwner && !isPublic, standing, refusalLines);

    // §6.1/§6.4: the ⋯ menu's entries are decided once for both platforms (`detailMenuOf`).
    //
    // ⛔ The delete CONFIRMATION DIALOG does NOT live in the menu: it stays a sibling, so it survives the menu closing
    // while the dialog is open.
    const menu = detailMenuOf({
        owner: viewerIsOwner,
        isPublic,
        hasMarks: marks.hasMarks,
        offersPrivate: true,
        offersPublic: standing === 'none',
    });

    const menuItem = (item: DetailMenuItem): ActionMenuItem => {
        switch (item) {
            case 'versions':
                return { id: item, label: detailActions.versionHistory, icon: 'clock', onSelect: nav.onVersions };
            case 'makePrivate':
                return { id: item, label: detailActions.makePrivate, icon: 'lock', onSelect: privateGate.request };
            case 'makePublic':
                return {
                    id: item,
                    label: detailActions.makePublic,
                    icon: 'globe',
                    // Offline, the write cannot be made: the row stays, and says why.
                    ...(offline ? { unavailable: detailActions.offline } : {}),
                    // A fresh confirm starts clean: an earlier failure is not news to it (review S3).
                    onSelect: () => {
                        setVisibility.reset();

                        if (recipe.publicNeedsStatement === true) {
                            openStatement();
                        } else {
                            makePublic.request();
                        }
                    },
                };
            case 'clearChecks':
                return { id: item, label: detailActions.clearChecks, icon: 'rotateCcw', onSelect: marks.clear };
        }
    };

    const hasMenu = menu.items.length > 0 || menu.destructive !== undefined;

    // FR-013 ratings: the viewer may rate a recipe they can read and do NOT own (Sc8); the backend enforces the rest.
    // Set errors win over remove (only one is in flight at a time — the control disables its inputs while pending).
    const ratingError = setRating.error ?? deleteRating.error;

    return {
        ready,
        viewerIsOwner,
        visibilityNotice,
        visibilityAnnouncement: announcement,
        // D7: a viewer may clone a PUBLIC recipe they do not own — the SAME `canClone` predicate on both platforms.
        primary: primaryOf({ viewerIsOwner, viewerCanClone: canClone(recipe, viewer) }),
        canStartCooking: isCookable({
            status: recipe.status,
            stepCount: countCookableSteps(recipe.steps.map((step) => step.instruction)),
        }),
        clone: {
            pending: cloneRecipe.isPending,
            run: () => cloneRecipe.mutate(id, { onSuccess: (created) => nav.onCloned(created.id) }),
        },
        menu: hasMenu
            ? {
                  triggerLabel: moreMenu.triggerFor.replace('{title}', recipe.title),
                  title: moreMenu.title,
                  closeLabel: moreMenu.close,
                  items: menu.items.map(menuItem),
                  ...(menu.destructive === undefined
                      ? {}
                      : {
                            destructiveItem: {
                                id: 'delete',
                                label: detailActions.deleteRecipe,
                                icon: 'trash',
                                onSelect: () => {
                                    if (!saving) {
                                        setDeleteOpen(true);
                                    }
                                },
                                ...(saving ? { unavailable: detailActions.saving } : {}),
                            },
                        }),
              }
            : undefined,
        rating: {
            mode: ratingModeFor({ viewerId, ownerId: recipe.ownerId }),
            average: recipe.averageRating,
            ratingCount: recipe.ratingCount,
            // The stars the input pre-selects: the server's `viewerRating` (DA4 — the rating hooks patch it
            // optimistically in the cache, so it never flickers back to the pre-write value before the refetch lands).
            selectedStars: recipe.viewerRating,
            pending: setRating.isPending || deleteRating.isPending,
            error: ratingErrorKindOf(ratingError),
            onRate: (stars) => setRating.mutate({ id, input: { stars } }),
            onRemove: () => deleteRating.mutate(id),
        },
        dialogs: {
            viewerIsOwner,
            recipeTitle: recipe.title,
            upsell: privateGate.sheet,
            makePublic: {
                ...makePublic.dialog,
                open: confirmOpen,
                busy: setVisibility.isPending,
                error: genericFailure,
            },
            statement: {
                open: statementOpen,
                surface: sheetSurface,
                recipeConfirmed: recipe.sourceConfirmed === true,
                ...(lockRefused ? { failureText: sourceCopy.lockedRefused } : {}),
                // Busy and failed are the write's own status, never stored beside it. A refusal that is not this sheet's to
                // say (a client bug) is said inside it, as the generic failure.
                state: {
                    ...sheet.state,
                    status: sheetStatusOf(setVisibility.isPending, genericFailure || lockRefused),
                },
                dispatch: sheet.dispatch,
                onConfirm: sheet.confirm,
                onDismiss: () => {
                    setStatementOpen(false);
                    setVisibility.reset();
                },
            },
            ...(refusedFoods === undefined
                ? {}
                : {
                      privateFoods: {
                          lines: refusedLinesOf(recipe.ingredients, refusedFoods, locale),
                          onOpenFood: (foodId: string) => nav.onOpenFood?.(foodId),
                          onClose: setVisibility.reset,
                      },
                  }),
            delete: {
                open: deleteOpen,
                deleting: deleteRecipe.isPending,
                // B17 — a failed delete left the dialog open with no explanation; surface an honest reason inside it.
                error: deleteRecipe.error !== null,
                // ⛔ The dialog may already be open when a write starts: its confirm is unavailable, and so is this.
                // ⛔ Close first, leave after the close commits (`useLeaveWhenClosed` says why).
                onConfirm: () => {
                    if (!saving) {
                        deleteRecipe.mutate(id, { onSuccess: () => setDeleteOpen(false) });
                    }
                },
                onCancel: () => setDeleteOpen(false),
                ...(saving ? { unavailable: detailActions.saving } : {}),
            },
        },
    };
}
