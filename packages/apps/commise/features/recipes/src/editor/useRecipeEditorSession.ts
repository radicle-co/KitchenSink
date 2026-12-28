'use client';

/**
 * @module @commise/features-recipes/editor — one editor session, as both platforms mount it (UI overhaul slice 7; owner
 * decisions D1, D10). The web container and the native screen each read the recipe and the device draft, then call
 * this; what they keep for themselves is their router, their read boundary and their platform leaves (the status
 * poller, the photo uploader).
 *
 * The session binds the editor's lifecycle (`useRecipeEditor`) to everything else it needs:
 *
 * - **The hand-offs, through a navigation port** ({@link EditorNavigation}): the editor says how it handed off, and each
 *   platform says where that goes (web pushes a route, native goes back or to the recipe). A first Publish is
 *   preceded by the visibility write (the editor's `writeVisibilityFirst`), so a recipe marked Private is never public
 *   first; a Save changes of a published recipe sends the visibility its answer lacks afterwards (`visibilityFollowUp`).
 *   Never a Private the server is known to refuse, which the finish reports instead.
 * - **A leave by another route than ×**: the exit checkpoint. Native hears Back and the swipe through `subscribeToLeave`
 *   (`beforeRemove`); on both platforms the editor UNMOUNTING is a leave too, because the web has no such event — browser
 *   Back or a shell link simply unmounts it.
 * - **The row editor, its line-status answers and the lookup retry**, every answer meeting the draft as it is then
 *   (`editor.dispatch`).
 * - **Paste a list**: offered while the editor says so (`pasteOffered`, D10), each line keeping its source while the
 *   editor says so (`pastedLineKeepsSource`), and a paste still joining holding the server create (`serverWriteFor`).
 *   The paste is composed after the editor, which it dispatches into, so the hold is made BEFORE both and handed to
 *   each (`hold.ts`): the paste writes it, a checkpoint reads it.
 *
 * No JSX: the sections each container draws are page composition (`docs/CODING_STANDARDS.md` §14.2).
 *
 * @pattern Mediator — the editor, the row editor, the paste and the navigation port coordinated in one place
 * @pattern Port — {@link EditorNavigation}, the platform's router behind the editor's hand-offs
 */
import type { ErrorReporter } from '@commise/features-core';
import type { Locale } from '@commise/i18n';
import { RecipeVisibility, type RecipeDetail } from '@kitchensink/recipe-core';
import { recipeQueries, recipeServiceKeys } from '@kitchensink/recipe-service-client';
import {
    useRebindIngredientLine,
    useRecipeServiceClient,
    useSetRecipeVisibility,
} from '@kitchensink/recipe-service-client/hooks';
import { useQueryClient } from '@tanstack/react-query';
import type { DraftAction } from '../form/draftAction.js';
import { useCallback, useEffect, useEffectEvent, useState } from 'react';

import { effectiveVisibility, heldVisibility, type PrivateRefusal } from '../actions/privateGate.js';
import { recipeIsPublished, refusalWhileDrafting } from '../actions/recipePrivateGate.js';
import type { LookupRetry, ObservedIngredientStatus, SettledAnswer } from '../form/ingredientStatus.js';
import { derivedVisibility } from '../form/sourceLink.js';
import { draftFloorErrors, meetsDraftFloor } from '../form/validate.js';
import { rebindRequestOf } from '../hooks/lineCommit.js';
import { useIngredientRowEditor, type IngredientRowEditor } from '../hooks/useIngredientRowEditor.js';
import { useLineNutrition } from '../hooks/useLineNutrition.js';
import { useLookupRetry } from '../hooks/useLookupRetry.js';
import {
    useRecipeEditor,
    type EditorExit,
    type EditorSeed,
    type EditorWritePort,
    type UseRecipeEditorResult,
} from '../hooks/useRecipeEditor.js';
import type { DraftStore } from './draftStore.js';
import { outcomeOfExit, type EditorFinish, type FinishedOutcome } from './finishedOutcome.js';
import { finishAnswerOf, raisesSomething, sameFinishAnswer } from './finishAnswer.js';
import { createHold, type Hold } from './hold.js';
import { previewRecipeOf } from './previewRecipe.js';
import type { DraftKeep } from './saveStatus.js';
import { useEditorPhotos, type EditorPhotos } from './useEditorPhotos.js';
import { useEditorSource, type EditorSource } from './useEditorSource.js';
import { useIngredientsPaste, type IngredientsPaste } from './useIngredientsPaste.js';
import { visibilityFollowUp } from './visibilityFollowUp.js';

/** Where the editor's hand-offs go: the platform's router, behind the editor's own vocabulary. */
export interface EditorNavigation {
    /**
     * The recipe was published, or its changes saved: show it, and tell the cook which (E8, `finishedNoticeOf`). When its Private was refused the finish carries that too, and the recipe page says the recipe
     * stayed public, inline (`visibilityNoticeOf`).
     */
    readonly finished: (recipeId: string, finish: EditorFinish) => void;
    /** The cook kept the server's copy, or discarded a published recipe's device changes: back to the recipe. */
    readonly leftForRecipe: (recipeId: string) => void;
    /** A recipe never published was discarded: go to My recipes. */
    readonly discarded: () => void;
    /**
     * Hear the editor being left by a route other than × (native Back, the swipe: React Navigation's `beforeRemove`).
     * Returns the unsubscribe. Each leave runs the exit checkpoint, which does nothing once the editor has handed off.
     */
    readonly subscribeToLeave?: (listener: () => void) => () => void;
}

/** Options for {@link useRecipeEditorSession}. */
export interface UseRecipeEditorSessionOptions {
    /** What the editor opens with: the settled recipe (edit) and the device draft. Captured once. */
    readonly seed: EditorSeed;
    readonly locale: Locale;
    /** Where the device draft is kept: on disk (native) or in this tab (web, D7). */
    readonly keep: DraftKeep;
    /** The offline write path (the app's `SyncQueue`). */
    readonly port: EditorWritePort;
    readonly drafts: DraftStore;
    readonly navigation: EditorNavigation;
    /** The app's error reporter (Sentry on both platforms), for failures the cook cannot see the cause of. */
    readonly reportError: ErrorReporter;
    /** Called with a new recipe's local ref once minted, and its server id once created (the web's URL keeps it). */
    readonly onRecipeRef?: (ref: string) => void;
    /** Open Paste a list at once: Home's first-run Paste ingredients (§7.5.4). */
    readonly openPaste: boolean;
    /**
     * Why the server is KNOWN to refuse a change to private for this cook (`useRecipePrivate().refusal`): `undefined`
     * while nothing is known, a loading or failed read of the paid features or the slot count included. REQUIRED: it
     * decides whether a Private may go out at all — on a create, and after a publish or Save changes. ⛔ Never a display
     * state: a fail-closed `hidden`, or a count that has not loaded, would withhold an entitled cook's Private and
     * publish the recipe.
     */
    readonly privateRefusal: PrivateRefusal | undefined;
}

/** The preview sheet's state and the recipe it shows. */
export interface EditorPreview {
    readonly open: boolean;
    /** Whether its window has left the screen, so another may open: iOS shows one window at a time. */
    readonly gone: boolean;
    readonly show: () => void;
    readonly hide: () => void;
    /** The sheet reports that its window has left the screen. */
    readonly dismissed: () => void;
    /** The draft as a recipe, for the sheet. */
    readonly recipe: RecipeDetail;
}

/** What a container draws the editor with. */
export interface RecipeEditorSession {
    readonly editor: UseRecipeEditorResult;
    readonly rowEditor: IngredientRowEditor;
    /** Raised by an open row editor (`hold.ts`); the ingredients field group writes it. */
    readonly rowEditHold: Hold;
    readonly nutrition: ReturnType<typeof useLineNutrition>;
    readonly lookupRetry: LookupRetry;
    readonly paste: IngredientsPaste;
    /** The Source (ADR-0089): the web page the recipe was copied from. */
    readonly source: EditorSource;
    /** A polled line's status answer, for the platform's status poller. */
    readonly applyLineStatus: (polledId: string, observed: ObservedIngredientStatus) => void;
    /** A field lost focus: the checkpoint the fields report. */
    readonly blur: () => void;
    /** Append pasted steps (Steps' heading action). */
    readonly appendSteps: (instructions: readonly string[]) => void;
    readonly preview: EditorPreview;
    /** The editor's photos: the manager the app's uploader draws, and the barrier a finish and a leave wait at. */
    readonly photos: EditorPhotos;
}

/**
 * One editor session.
 *
 * @param options - The seed, the ports and the navigation.
 * @returns What the container draws the editor with.
 * @sideEffect Through the editor and its hooks: device draft writes, outbox submits, lookups and the visibility write.
 */
export function useRecipeEditorSession(options: UseRecipeEditorSessionOptions): RecipeEditorSession {
    const { seed, locale, keep, port, drafts, navigation, reportError, onRecipeRef, openPaste } = options;
    const { privateRefusal } = options;
    const client = useRecipeServiceClient();
    const queryClient = useQueryClient();
    const setVisibility = useSetRecipeVisibility();
    const rebind = useRebindIngredientLine();
    const [previewWindow, setPreviewWindow] = useState<'open' | 'leaving' | 'gone'>('gone');

    const hidePreview = (): void => {
        setPreviewWindow((now) => (now === 'open' ? 'leaving' : now));
    };

    // Made before the editor and the paste, which each need the other: the paste writes it, a checkpoint reads it.
    const [pasteHold] = useState(createHold);
    // Raised by an open row editor, read by the editor's checkpoints: the row's Cancel must still have a line to put back.
    const [rowEditHold] = useState(createHold);

    /**
     * Published, or its changes saved: visibility follows its answer, then the recipe shows. A Private the server is known
     * to refuse is not sent, and the finish says so (`visibilityFollowUp`). @sideEffect
     */
    const finished = (stored: RecipeDetail, outcome: FinishedOutcome): void => {
        const followUp = visibilityFollowUp(derivedVisibility(editor.values, stored), stored, privateRefusal);

        if (followUp.kind === 'send') {
            setVisibility.mutate({ id: stored.id, visibility: followUp.visibility });
        }

        // The recipe page opens once its photos have landed (or the cook lets them go): the navigation unmounts the
        // editor, and with it any photo still uploading.
        photos.finishWhenSettled(() =>
            navigation.finished(stored.id, {
                outcome,
                privateRefused: followUp.kind === 'refused' ? followUp.refusal : undefined,
                staysPrivate: followUp.kind === 'none' && stored.visibility === RecipeVisibility.PRIVATE,
            }),
        );
    };

    const onExit = (exit: EditorExit): void => {
        switch (exit.kind) {
            case 'published':
            case 'changesSaved':
                finished(exit.recipe, outcomeOfExit(exit));

                return;

            case 'leftForRecipe':
                // ⛔ The recipe's read goes stale first: a parked save the cook just discarded may have landed, and the
                // page must show what the server holds, not the copy cached for the last 30 s.
                void queryClient.invalidateQueries({ queryKey: recipeQueries(client).detail(exit.recipeId).queryKey });
                navigation.leftForRecipe(exit.recipeId);

                return;

            case 'discarded':
                navigation.discarded();

                return;

            default: {
                const unreachable: never = exit;

                return unreachable;
            }
        }
    };

    const editor = useRecipeEditor(seed, {
        locale,
        port,
        drafts,
        keep,
        onExit,
        reportError,
        ...(onRecipeRef === undefined ? {} : { onRecipeRef }),
        rebindLine: (address, target) => rebind.mutateAsync(rebindRequestOf(address, target)),
        // The first Publish's visibility goes first (`writeVisibilityFirst`), through the same mutation the recipe page reads
        // a refusal from.
        setVisibility: (id, visibility) => setVisibility.mutateAsync({ id, visibility }),
        // The outbox's cache observer writes each synced recipe write's answer here, so this is usually a cache read.
        readRecipe: (id) => queryClient.ensureQueryData(recipeQueries(client).detail(id)),
        pasteHold,
        rowEditHold,
        privateRefusal,
    });

    // Preview may be open while a Publish or Save changes is out. It closes when the answer has something to show, and not
    // whenever the status leaves `finishing`: the status also moves between two steps of one Publish. Derived during render
    // from the last answer (React's derived-state pattern): no effect.
    const answer = finishAnswerOf(editor);
    const [seenAnswer, setSeenAnswer] = useState(answer);

    if (!sameFinishAnswer(answer, seenAnswer)) {
        setSeenAnswer(answer);

        if (raisesSomething(answer, seenAnswer)) {
            hidePreview();
        }
    }

    const photos = useEditorPhotos({
        recipeId: editor.recipeId,
        draftFloorMet: meetsDraftFloor(editor.values),
        titleMissing: draftFloorErrors(editor.values).title === 'titleRequired',
        checkpoint: editor.checkpoint,
    });

    // ADR-0073 section 12: a write that PARKS before the first publish may be a Publish the server refused for want of a
    // private slot the client could not see coming (the slot read had failed or was stale, so the Publish was sent by
    // design). Try again asks the gate with the standing as it is then, so the standing is re-read now, when it matters.
    // It is an event in the outbox, outside React, which is what an effect is for. A published recipe's Save changes takes
    // no slot, so only a recipe not yet published asks.
    const publishParked = editor.parked !== undefined && editor.lifecycle !== 'published';
    useEffect(() => {
        if (publishParked) {
            void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.recipePrivateSlots });
        }
    }, [publishParked, queryClient]);

    // Every way out of the editor does what × does (build spec §3.5, ADR-0057 §2): the exit checkpoint. × runs its own
    // first; any later one is refused while that write is on the wire, finds nothing changed, or finds the lane closed by
    // a hand-off (Publish, Save changes, Discard), so a second exit does nothing.
    const { subscribeToLeave } = navigation;
    const onLeave = useEffectEvent((): void => editor.checkpoint('editorExit'));
    // A leave the route guard holds (a photo not uploaded yet) is not a leave yet: the cook may answer Stay. The unmount
    // below runs the exit for a leave that goes ahead.
    const onLeaveHeard = useEffectEvent((): void => {
        if (!photos.atRisk) {
            onLeave();
        }
    });
    useEffect(() => subscribeToLeave?.(() => onLeaveHeard()), [subscribeToLeave]);
    // ⛔ The unmount is a leave (browser Back, a shell link, the session ending). It runs AT the cleanup, never deferred:
    // a session end clears the cook's stores from the provider's effect in the same commit, which runs after this
    // cleanup, so the clear is queued behind whatever this checkpoint writes. ⚠️ StrictMode's development replay runs
    // it once at mount as well: an untouched editor writes nothing, and a reopened draft's exit checkpoint is one it
    // would take at its first section change anyway.
    useEffect(() => () => onLeave(), []);

    // Poll and retry answers land after a network call, so both go through `editor.dispatch`, which meets the draft as
    // it is then.
    const { dispatch } = editor;
    const applyLineStatus = useCallback(
        (polledId: string, observed: ObservedIngredientStatus): void => {
            dispatch({ kind: 'settleIngredientLines', answers: [{ polledId, observed }] });
        },
        [dispatch],
    );
    const applyLineStatuses = useCallback(
        (answers: readonly SettledAnswer[]): void => {
            dispatch({ kind: 'settleIngredientLines', answers });
        },
        [dispatch],
    );
    const lookupRetry = useLookupRetry(applyLineStatuses);
    const nutrition = useLineNutrition(editor.values);
    // A stored line moves through the editor's rebind command (ADR-0045); any other is a draft transition. Before the
    // server create nothing is stored, so the surface is the create form's.
    const rowEditor = useIngredientRowEditor({
        surface:
            editor.recipeId === undefined
                ? { kind: 'createForm', dispatch }
                : { kind: 'editForm', dispatch, command: editor.lineCommand },
        lines: editor.values.ingredients,
    });
    const source = useEditorSource({
        values: editor.values,
        dispatch,
        recipe: seed.recipe,
        refused: editor.refusedFields.has('source'),
        ...(editor.paidSiteStated === undefined ? {} : { paidSiteStated: editor.paidSiteStated }),
    });
    // ADR-0095: a paste joined the draft, so Publish must ask where the recipe is from. The mark is the client's word that
    // content was pasted, and it is set where the paste lands, not where it was offered.
    const { setField } = editor;

    const pasteDispatch = (action: DraftAction): void => {
        dispatch(action);
        setField('pasted', true);
    };

    const paste = useIngredientsPaste({
        offered: editor.pasteAvailable,
        keepsSource: editor.pasteKeepsSource,
        dispatch: pasteDispatch,
        lineKeys: editor.values.ingredients.map((line) => line.key),
        initiallyOpen: openPaste,
        hold: pasteHold,
        rowEditor,
        keep,
        // A line the review confirms binds by itself only while the recipe is a draft (paste is offered until the first
        // publish, D10): a published recipe's lines change only at the cook's Save changes.
        autoBind: editor.pasteAvailable,
        onSource: (extraction) => source.applyPasted(extraction, 'ingredients'),
    });

    return {
        editor,
        rowEditor,
        rowEditHold,
        nutrition,
        lookupRetry,
        paste,
        source,
        applyLineStatus,
        blur: () => editor.checkpoint('fieldBlur'),
        appendSteps: (instructions) => pasteDispatch({ kind: 'appendSteps', instructions }),
        photos,
        preview: {
            open: previewWindow === 'open',
            gone: previewWindow === 'gone',
            show: () => {
                setPreviewWindow('open');
            },
            hide: hidePreview,
            // Only a leaving window goes: a late report of an earlier close says nothing about one opened since.
            dismissed: () => {
                setPreviewWindow((now) => (now === 'leaving' ? 'gone' : now));
            },
            // What will be sent, as the field shows it (`effectiveVisibility`). A draft holds no slot, so it is previewed
            // under the refusals that apply to a draft (ADR-0073 section 12).
            recipe: previewRecipeOf({
                values: {
                    ...editor.values,
                    visibility: effectiveVisibility(
                        recipeIsPublished(seed.recipe) ? privateRefusal : refusalWhileDrafting(privateRefusal),
                        heldVisibility(
                            seed.recipe?.visibility ?? RecipeVisibility.PUBLIC,
                            derivedVisibility(editor.values, seed.recipe),
                        ),
                        // ⛔ DERIVED (ADR-0089): a draft with a web link is previewed as the private recipe it will be.
                        derivedVisibility(editor.values, seed.recipe),
                    ),
                },
                recipe: seed.recipe,
                now: new Date().toISOString(),
            }),
        },
    };
}
