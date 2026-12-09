/**
 * {@link useRecipeEditor} — the one-page editor's lifecycle (slice 7; owner decisions D1, D7, D9; blueprint A3/A4;
 * ADR-0057, ADR-0058).
 *
 * REWRITTEN for slice 7. The wizard's step state, Save Draft, the five-minute auto-save and the direct `useUpdateRecipe`
 * write are gone; their coverage moved here as follows: seed-once and the version a write names (§ seed), the 409 →
 * conflict invariant and its resolutions (§ conflict), the rebind command queue (§ rebind). Every server write now goes
 * through the outbox port, so the port is a fake that records what was submitted and lets the test answer it — the
 * settlement bus is the only way the editor learns anything, which is the contract.
 */
import type { ErrorReporter } from '@commise/features-core';
import { act, renderHook } from '@testing-library/react';
import {
    RecipeSourceType,
    RecipeStatus,
    RecipeVisibility,
    UNRECOGNISED_STATEMENT_KIND,
    type RecipeDetail,
    type RecipeSnapshot,
    type VersionConflictSide,
} from '@kitchensink/recipe-core';
import { makeRecipeVersion } from '@kitchensink/recipe-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeFakeEditorWritePort as fakePort } from '../../__fixtures__/editorWritePort.js';
import { makeIngredientView, makeRecipeDetail as makeBaseRecipeDetail } from '../../__fixtures__/index.js';

/**
 * A recipe as the editor meets one: with a cuisine, which Publish needs since 2026-10-13. The shared Object Mother states
 * none, and every Publish case here is about the editor's machinery, not the cuisine rule (`validate.test.ts` owns it).
 */
const makeRecipeDetail = (...[overrides]: Parameters<typeof makeBaseRecipeDetail>) =>
    makeBaseRecipeDetail({ cuisine: 'Italian', ...overrides });

import { DEVICE_SAVE_IDLE_MS, SERVER_CHECKPOINT_IDLE_MS } from '../../editor/checkpointPolicy.js';
import { PrivateSlotsFullError } from '@kitchensink/recipe-service-client';

import type { PrivateRefusal } from '../../actions/privateGate.js';
import { errorsStillHolding } from '../../editor/gate.js';
import { createHold, type Hold } from '../../editor/hold.js';
import type { DraftMemento, DraftStore } from '../../editor/draftStore.js';
import { seedLineKey, type IngredientLineKey } from '../../form/lineKey.js';
import { toDraftValues } from '../../editor/draftStore.js';
import { toRecipeFormValues } from '../../form/wire.js';
import { draftToSnapshot } from '../../versions/merge.js';
import type { RebindLineSend } from '../lineCommit.js';
import { isDiscardPromiseBrokenError } from '../../editor/discardPromiseBrokenError.js';
import { refusedRowsOf } from '../../foodPage/privateFoodsRefusal.js';
import {
    useRecipeEditor,
    type EditorExit,
    type EditorSeed,
    type UseRecipeEditorResult,
    type VisibilitySend,
} from '../useRecipeEditor.js';

/** A device draft store that records what it was asked. */
function fakeDrafts(): DraftStore & {
    readonly saved: DraftMemento[];
    readonly discarded: string[];
    readonly adopted: unknown[];
} {
    const saved: DraftMemento[] = [];
    const discarded: string[] = [];
    const adopted: unknown[] = [];

    return {
        saved,
        discarded,
        adopted,
        load: vi.fn(async () => undefined),
        save: vi.fn(async (memento: DraftMemento) => {
            saved.push(memento);
        }),
        discard: vi.fn(async (ref: string) => {
            discarded.push(ref);
        }),
        adopt: vi.fn(async (ref: string, answer: unknown) => {
            adopted.push([ref, answer]);
        }),
        clear: vi.fn(async () => undefined),
    };
}

/** A version-conflict side at `versionNumber`, holding `snapshot`. */
function sideAt(
    versionNumber: number,
    snapshot: RecipeSnapshot = makeRecipeVersion({ versionNumber }).snapshot,
): VersionConflictSide {
    return { versionNumber, updatedAt: '2026-10-09T10:00:00.000Z', snapshot };
}

const PUBLISHED = makeRecipeDetail({ id: 'rec_1', currentVersion: 3, status: RecipeStatus.PUBLISHED });
const NEVER_PUBLISHED = makeRecipeDetail({ id: 'rec_1', currentVersion: 3, status: RecipeStatus.DRAFT });

function mount(
    seed: EditorSeed = {},
    pasteHold?: Hold,
    port = fakePort(),
    // A function when the refusal changes during the case (a slot read that answers after a Publish was sent).
    privateRefusal: PrivateRefusal | undefined | (() => PrivateRefusal | undefined) = undefined,
    rowEditHold?: Hold,
) {
    const drafts = fakeDrafts();
    const onExit = vi.fn<(exit: EditorExit) => void>();
    const onRecipeRef = vi.fn<(ref: string) => void>();
    const rebindLine = vi.fn<RebindLineSend>(async () => {
        throw new Error('rebindLine: not expected in this test');
    });
    const setVisibility = vi.fn<VisibilitySend>(async () => {
        throw new Error('setVisibility: not expected in this test');
    });
    const readRecipe = vi.fn<(id: string) => Promise<RecipeDetail>>(async () => {
        throw new Error('readRecipe: not expected in this test');
    });
    const rereadRecipe = vi.fn<(id: string) => Promise<RecipeDetail>>(() =>
        Promise.reject(new Error('rereadRecipe: not expected in this test')),
    );
    const reportError = vi.fn<ErrorReporter>();
    const view = renderHook(
        (props: { readonly seed: EditorSeed; readonly pastePending?: boolean }) =>
            useRecipeEditor(props.seed, {
                locale: 'en',
                privateRefusal: typeof privateRefusal === 'function' ? privateRefusal() : privateRefusal,
                port,
                drafts,
                keep: 'disk',
                onExit,
                onRecipeRef,
                rebindLine,
                setVisibility,
                readRecipe,
                rereadRecipe,
                reportError,
                pastePending: props.pastePending ?? false,
                ...(pasteHold === undefined ? {} : { pasteHold }),
                ...(rowEditHold === undefined ? {} : { rowEditHold }),
                now: () => new Date('2026-10-09T12:00:00.000Z'),
            }),
        { initialProps: { seed } as { readonly seed: EditorSeed; readonly pastePending?: boolean } },
    );

    return {
        ...view,
        port,
        drafts,
        onExit,
        onRecipeRef,
        rebindLine,
        setVisibility,
        readRecipe,
        rereadRecipe,
        reportError,
    };
}

/** Type a title (the draft floor's one requirement). */
/** The errors a view draws: the refused fields, read from the draft as it is now (`errorsStillHolding`). */
function errorsOf(result: { readonly current: UseRecipeEditorResult }, pendingEntryText = '') {
    return errorsStillHolding(result.current.refusedFields, result.current.values, pendingEntryText);
}

function typeTitle(result: { readonly current: UseRecipeEditorResult }, title = 'Soup'): void {
    act(() => {
        result.current.setField('title', title);
    });
}

/** Flush the promise callbacks of fake async ports. */
async function settle(): Promise<void> {
    await act(async () => {
        await Promise.resolve();
    });
}

beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
});

afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
});

describe('a new recipe', () => {
    it('opens blank, unsaved, with nothing stored and paste available (D10)', () => {
        const { result, drafts, port } = mount();

        expect(result.current.lifecycle).toBe('unsaved');
        expect(result.current.recipeId).toBeUndefined();
        expect(result.current.saveStatus).toEqual({ kind: 'unsaved' });
        expect(result.current.pasteAvailable).toBe(true);
        expect(drafts.save).not.toHaveBeenCalled();
        expect(port.submitExclusive).not.toHaveBeenCalled();
    });

    it('⛔ stores nothing for an opened-and-left New recipe: no draft, no server write (A4)', async () => {
        const { result, drafts, port } = mount();

        act(() => {
            result.current.checkpoint('editorExit');
        });
        await settle();

        expect(drafts.save).not.toHaveBeenCalled();
        expect(port.submitExclusive).not.toHaveBeenCalled();
    });

    it('keeps the device draft one second after typing stops, under a local ref minted at the first input', async () => {
        const { result, drafts, onRecipeRef } = mount();

        act(() => {
            result.current.setField('description', 'Creamy.');
        });
        act(() => {
            vi.advanceTimersByTime(DEVICE_SAVE_IDLE_MS - 1);
        });
        expect(drafts.save).not.toHaveBeenCalled();

        act(() => {
            vi.advanceTimersByTime(1);
        });
        await settle();

        expect(drafts.saved).toHaveLength(1);
        expect(drafts.saved[0]).toMatchObject({ baseVersion: null, values: { description: 'Creamy.' } });
        expect(drafts.saved[0]?.recipeRef).toMatch(/^local:recipe:/);
        expect(onRecipeRef).toHaveBeenCalledWith(drafts.saved[0]?.recipeRef);
        expect(result.current.saveStatus).toEqual({ kind: 'keptOnDevice', store: 'disk', awaiting: 'checkpoint' });
    });

    it('⛔ does not reach the server below the draft floor (no title), whatever the checkpoint', async () => {
        const { result, port } = mount();

        act(() => {
            result.current.setField('description', 'Creamy.');
        });
        act(() => {
            result.current.checkpoint('sectionChange');
            vi.advanceTimersByTime(SERVER_CHECKPOINT_IDLE_MS);
        });
        await settle();

        expect(port.submitExclusive).not.toHaveBeenCalled();
    });

    it('creates the recipe at the first checkpoint past the floor, as a draft, keyed by its local ref', async () => {
        const { result, port } = mount();

        typeTitle(result);
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();

        const [create] = port.submitted;
        expect(create).toMatchObject({ entity: 'recipe', intentKind: 'create', dependsOn: [] });
        expect(create?.localId).toMatch(/^local:recipe:/);
        expect(create?.produces).toBe(create?.localId);
        expect(create?.payload).toMatchObject({ input: { title: 'Soup', status: RecipeStatus.DRAFT } });
        expect(result.current.saveStatus).toEqual({ kind: 'syncing' });
    });

    it('checkpoints by itself ten seconds after typing stops', async () => {
        const { result, port } = mount();

        typeTitle(result);
        act(() => {
            vi.advanceTimersByTime(SERVER_CHECKPOINT_IDLE_MS - 1);
        });
        await settle();
        expect(port.submitExclusive).not.toHaveBeenCalled();

        act(() => {
            vi.advanceTimersByTime(1);
        });
        await settle();

        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['create']);
    });

    it('adopts the create`s answer: the server id, its version, the draft moved to the id; paste stays (D10)', async () => {
        const { result, port, drafts, onRecipeRef } = mount();

        typeTitle(result);
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();

        const localRef = port.submitted[0]?.localId ?? '';
        const created = makeRecipeDetail({
            id: 'rec_new',
            currentVersion: 1,
            status: RecipeStatus.DRAFT,
            title: 'Soup',
        });

        act(() => {
            port.sync(port.lastSeq(), created);
        });
        await settle();

        expect(result.current.recipeId).toBe('rec_new');
        expect(result.current.lifecycle).toBe('neverPublished');
        // REWRITTEN (owner D10, 2026-10-09): paste lasts until the first PUBLISH, not the first server save.
        expect(result.current.pasteAvailable).toBe(true);
        expect(drafts.adopt).toHaveBeenCalledWith(localRef, { serverId: 'rec_new', version: 1 });
        expect(onRecipeRef).toHaveBeenLastCalledWith('rec_new');

        // ⛔ The next write is an update naming the version the create returned (ADR-0057: the editor owns the token).
        act(() => {
            result.current.setField('description', 'Creamy.');
        });
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();

        expect(port.submitted.at(-1)).toMatchObject({
            intentKind: 'update',
            localId: 'rec_new',
            payload: { id: 'rec_new', input: { description: 'Creamy.', expectedVersion: 1 } },
        });
        expect(port.submitted.at(-1)?.payload).not.toHaveProperty('input.status');
    });

    it('⛔ never sends a second write beside one on the wire: the checkpoint waits for the answer, then runs', async () => {
        const { result, port } = mount();

        typeTitle(result);
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();
        const createSeq = port.lastSeq();
        port.claim(createSeq);

        act(() => {
            result.current.setField('description', 'Creamy.');
        });
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();
        expect(port.submitted).toHaveLength(1);

        act(() => {
            port.sync(createSeq, makeRecipeDetail({ id: 'rec_new', currentVersion: 1, status: RecipeStatus.DRAFT }));
        });
        await settle();
        await settle();

        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['create', 'update']);
        expect(port.submitted[1]?.payload).toMatchObject({ input: { description: 'Creamy.', expectedVersion: 1 } });
    });
});

/**
 * ⛔ AN ANSWER CAN ARRIVE BEFORE THE EDITOR HAS RECORDED WHAT IT ASKED. The outbox drains as soon as a write is queued,
 * so on a fast network the settlement is published before the promise of `submitExclusive` has resolved in the editor:
 * the editor must still recognise it as its own, or the create's id and version are lost and every later update names
 * the wrong version.
 */
describe('leaving the editor while the create is on the wire (E3)', () => {
    /** Type a title and put the create on the wire, returning the ref it was minted under. */
    async function createOnTheWire(view: ReturnType<typeof mount>): Promise<void> {
        typeTitle(view.result);
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        view.port.claim(view.port.lastSeq());
    }

    it('⛔ does not move the URL to the created recipe once the cook has left: that replaceState discards the push', async () => {
        const view = mount();

        await createOnTheWire(view);
        act(() => {
            view.result.current.checkpoint('editorExit');
        });
        view.onRecipeRef.mockClear();

        act(() => {
            view.port.sync(
                view.port.lastSeq(),
                makeRecipeDetail({ id: 'rec_new', currentVersion: 1, status: RecipeStatus.DRAFT }),
            );
        });
        await settle();

        // The server facts still move (the draft follows the id), only the address bar stops following.
        expect(view.result.current.recipeId).toBe('rec_new');
        expect(view.onRecipeRef).not.toHaveBeenCalled();
    });

    it('does not mint a URL ref for input that arrives after the leave', async () => {
        const view = mount();

        act(() => {
            view.result.current.checkpoint('editorExit');
        });
        act(() => {
            view.result.current.setField('description', 'Creamy.');
        });
        act(() => {
            vi.advanceTimersByTime(DEVICE_SAVE_IDLE_MS);
        });
        await settle();

        expect(view.onRecipeRef).not.toHaveBeenCalled();
    });

    it('still follows the created recipe while the cook stays: the exit-less checkpoints are unchanged', async () => {
        const view = mount();

        await createOnTheWire(view);
        view.onRecipeRef.mockClear();
        act(() => {
            view.port.sync(
                view.port.lastSeq(),
                makeRecipeDetail({ id: 'rec_new', currentVersion: 1, status: RecipeStatus.DRAFT }),
            );
        });
        await settle();

        expect(view.onRecipeRef).toHaveBeenCalledExactlyOnceWith('rec_new');
    });
});

describe('an answer that lands before the editor recorded the write', () => {
    it('is still adopted as the outstanding write`s answer', async () => {
        const { result, port, drafts } = mount();
        const created = makeRecipeDetail({ id: 'rec_fast', currentVersion: 1, status: RecipeStatus.DRAFT });
        const queue = port.submitExclusive.getMockImplementation();
        port.submitExclusive.mockImplementationOnce(async (intent) => {
            const outcome = await queue!(intent);
            // The drain answers before the editor sees `queued`.
            port.sync(outcome.kind === 'resolved' ? 0 : outcome.seq, created);

            return outcome;
        });

        typeTitle(result);
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();
        await settle();

        expect(result.current.recipeId).toBe('rec_fast');
        expect(drafts.adopt).toHaveBeenCalledWith(expect.stringMatching(/^local:recipe:/u), {
            serverId: 'rec_fast',
            version: 1,
        });
    });
});

/**
 * One recipe, one lane, across two editors of it (finding 1 of the 2026-10-10 review). Back unmounts the editor, whose
 * exit checkpoint queues the create; Forward (or a reload) opens a second editor on the same local ref before the create
 * has answered. That editor's checkpoint met the create on the wire, recorded only a deferred trigger, and dropped the
 * record's number, so the create's answer went to nobody; the next checkpoint, once the synced record had left the log,
 * created the recipe again. Every case below allows exactly ONE create.
 */
describe('a second editor of a recipe whose create the first one queued', () => {
    const CREATED = makeRecipeDetail({ id: 'rec_x', title: 'Soup', currentVersion: 1, status: RecipeStatus.DRAFT });

    /** The first editor: titled, then left (Back), its exit checkpoint queuing the create. */
    async function leftWithCreateQueued() {
        const first = mount();
        typeTitle(first.result);
        act(() => {
            first.result.current.checkpoint('editorExit');
        });
        await settle();
        const ref = first.port.submitted[0]?.localId ?? '';
        first.unmount();

        return { port: first.port, ref, seq: first.port.lastSeq() };
    }

    /** The device draft the first editor left: what the second one opens with. */
    function mementoOf(ref: string): DraftMemento {
        return {
            recipeRef: ref,
            baseVersion: null,
            values: toDraftValues({ ...toRecipeFormValues(CREATED), title: 'Soup', ingredients: [] }),
            pendingRebinds: [],
            savedAt: '2026-10-09T11:59:00.000Z',
        };
    }

    const creates = (port: ReturnType<typeof fakePort>) =>
        port.submitted.filter((intent) => intent.intentKind === 'create');

    it('⛔ the create on the wire: the second editor adopts its answer, and sends its own edit as an update', async () => {
        const { port, ref, seq } = await leftWithCreateQueued();
        port.claim(seq);
        const second = mount({ memento: mementoOf(ref) }, undefined, port);

        act(() => {
            second.result.current.setField('description', 'Typed after Forward.');
        });
        act(() => {
            second.result.current.checkpoint('sectionChange');
        });
        await settle();
        act(() => {
            port.sync(seq, CREATED);
        });
        await settle();
        await settle();

        expect(creates(port)).toHaveLength(1);
        expect(second.result.current.recipeId).toBe('rec_x');
        expect(port.submitted.at(-1)).toMatchObject({
            intentKind: 'update',
            localId: 'rec_x',
            payload: { id: 'rec_x', input: { description: 'Typed after Forward.', expectedVersion: 1 } },
        });
        expect(second.onRecipeRef).toHaveBeenCalledWith('rec_x');
    });

    it('⛔ the create answers before the second editor learns it was in the way: the early answer is still adopted', async () => {
        const { port, ref, seq } = await leftWithCreateQueued();
        port.claim(seq);
        const second = mount({ memento: mementoOf(ref) }, undefined, port);
        const queue = port.submitExclusive.getMockImplementation();
        port.submitExclusive.mockImplementationOnce(async (intent) => {
            const outcome = await queue!(intent);
            port.sync(seq, CREATED);

            return outcome;
        });

        act(() => {
            second.result.current.setField('description', 'Typed after Forward.');
        });
        act(() => {
            second.result.current.checkpoint('sectionChange');
        });
        await settle();
        await settle();
        await settle();

        expect(creates(port)).toHaveLength(1);
        expect(second.result.current.recipeId).toBe('rec_x');
    });

    it('⛔ the create already synced: the outbox answers `resolved`, and the editor reads the recipe and updates it', async () => {
        const { port, ref, seq } = await leftWithCreateQueued();
        act(() => {
            port.sync(seq, CREATED);
        });
        const second = mount({ memento: mementoOf(ref) }, undefined, port);
        second.readRecipe.mockResolvedValue(CREATED);

        act(() => {
            second.result.current.setField('description', 'Typed after Forward.');
        });
        act(() => {
            second.result.current.checkpoint('sectionChange');
        });
        await settle();
        await settle();
        await settle();

        expect(second.readRecipe).toHaveBeenCalledWith('rec_x');
        expect(creates(port)).toHaveLength(1);
        expect(second.result.current.recipeId).toBe('rec_x');
        expect(second.drafts.adopt).toHaveBeenCalledWith(ref, { serverId: 'rec_x', version: 1 });
        expect(port.submitted.at(-1)).toMatchObject({
            intentKind: 'update',
            payload: { id: 'rec_x', input: { description: 'Typed after Forward.', expectedVersion: 1 } },
        });
    });

    it('a `resolved` met by the exit checkpoint of an untouched second editor moves the draft and never navigates', async () => {
        const { port, ref, seq } = await leftWithCreateQueued();
        act(() => {
            port.sync(seq, CREATED);
        });
        const second = mount({ memento: mementoOf(ref) }, undefined, port);
        second.readRecipe.mockResolvedValue(CREATED);

        act(() => {
            second.result.current.checkpoint('editorExit');
        });
        second.unmount();
        await settle();
        await settle();

        expect(creates(port)).toHaveLength(1);
        expect(second.drafts.adopt).toHaveBeenCalledWith(ref, { serverId: 'rec_x', version: 1 });
        expect(second.onExit).not.toHaveBeenCalled();
    });

    it('⛔ the recipe cannot be read (offline): no second create, now or at the next checkpoint', async () => {
        const { port, ref, seq } = await leftWithCreateQueued();
        act(() => {
            port.sync(seq, CREATED);
        });
        const second = mount({ memento: mementoOf(ref) }, undefined, port);
        second.readRecipe.mockRejectedValue(new Error('offline'));

        act(() => {
            second.result.current.checkpoint('sectionChange');
        });
        await settle();
        act(() => {
            second.result.current.checkpoint('sectionChange');
        });
        await settle();

        expect(creates(port)).toHaveLength(1);
        expect(second.result.current.recipeId).toBeUndefined();
    });
});

describe('Publish', () => {
    it('refuses an incomplete recipe: field errors, the first section, Fix statuses — and sends nothing', async () => {
        const { result, port } = mount();

        typeTitle(result);
        let outcome: unknown;
        act(() => {
            outcome = result.current.publish('');
        });
        await settle();

        // A title alone: the cuisine is missing too (owner 2026-10-13), and Details comes first in page order.
        expect(outcome).toMatchObject({ kind: 'refused', section: 'details' });
        expect(errorsOf(result)).toMatchObject({
            cuisine: 'cuisineRequired',
            ingredients: 'ingredientsEmpty',
            steps: 'stepsRequired',
        });
        expect(result.current.publishAttempted).toBe(true);
        expect(port.submitExclusive).not.toHaveBeenCalled();
    });

    /**
     * A refused Publish's field error goes when the cook fixes the field. Run 38973223138 (Maestro `cuisineField`): the
     * cuisine kept its red edge and "Choose a cuisine, or type your own." after a cuisine was picked, because the gate's
     * errors were recorded once, at the press, and only the section badges read the draft live.
     */
    it('drops a refused field error once the draft no longer has it, and keeps the ones it still has', async () => {
        const { result } = mount();

        typeTitle(result);
        act(() => {
            result.current.publish('');
        });
        await settle();
        expect(errorsOf(result).cuisine).toBe('cuisineRequired');

        act(() => {
            result.current.setField('cuisine', 'Nyonya');
        });

        expect(errorsOf(result).cuisine).toBeUndefined();
        expect(errorsOf(result)).toMatchObject({ ingredients: 'ingredientsEmpty', steps: 'stepsRequired' });
        expect(result.current.publishAttempted).toBe(true);
    });

    it('never gives a field an error the last refused press did not record, however the draft changes', async () => {
        const { result } = mount();

        typeTitle(result);
        act(() => {
            result.current.publish('');
        });
        await settle();
        expect(errorsOf(result).title).toBeUndefined();

        act(() => {
            result.current.setField('title', '');
        });

        expect(errorsOf(result).title).toBeUndefined();
    });

    it('shows the reason a refused field fails NOW, not the reason it failed at the press', async () => {
        const { result } = mount();

        act(() => {
            result.current.publish('');
        });
        await settle();
        expect(errorsOf(result).title).toBe('titleRequired');

        act(() => {
            result.current.setField('title', 'x'.repeat(121));
        });

        expect(errorsOf(result).title).toBe('titleTooLong');
    });

    it('creates a complete new recipe as published, waits for the answer, then hands off as a first publish', async () => {
        const recipe = makeRecipeDetail({ id: 'rec_x', currentVersion: 1, status: RecipeStatus.PUBLISHED });
        const { result, port, drafts, onExit } = mount();

        act(() => {
            result.current.setValues(toRecipeFormValues(recipe));
        });
        act(() => {
            result.current.publish('');
        });
        await settle();

        expect(port.submitted[0]).toMatchObject({ intentKind: 'create', payload: { input: { status: 'published' } } });
        expect(result.current.state.status).toBe('finishing');
        expect(onExit).not.toHaveBeenCalled();

        act(() => {
            port.sync(port.lastSeq(), recipe);
        });
        await settle();

        expect(onExit).toHaveBeenCalledWith({ kind: 'published', recipe, firstPublish: true });
        expect(drafts.discard).toHaveBeenCalledWith('rec_x');
        expect(result.current.state.status).toBe('done');
    });

    /**
     * ⛔ A PARKED SLOT'S RECORD IS NOT THIS EDITOR'S WRITE. The outbox answers `parked` when an older record of the recipe
     * stands in the way: the draft just submitted was NOT queued. The lane must track that record as one this editor did
     * not send (`sent` undefined), so when a drain later re-sends it the server's own answer is adopted — and a Publish
     * pressed into the parked slot is not reported as published.
     */
    it('⛔ a Publish answered `parked` does not own the parked record: its later sync is not a publish', async () => {
        const { result, port, onExit } = mount({ recipe: NEVER_PUBLISHED });

        port.submitExclusive.mockResolvedValueOnce({ kind: 'parked', seq: 7 });
        act(() => {
            result.current.publish('');
        });
        await settle();

        act(() => {
            port.sync(7, { ...NEVER_PUBLISHED, currentVersion: 4, title: 'Older parked body' });
        });
        await settle();

        expect(onExit).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'published' }));
    });

    it('publishes a never-published draft with an update that names its version', async () => {
        const { result, port, onExit } = mount({ recipe: NEVER_PUBLISHED });

        act(() => {
            result.current.publish('');
        });
        await settle();

        expect(port.submitted[0]).toMatchObject({
            intentKind: 'update',
            localId: 'rec_1',
            payload: { input: { status: 'published', expectedVersion: 3 } },
        });

        act(() => {
            port.sync(port.lastSeq(), { ...NEVER_PUBLISHED, currentVersion: 4, status: RecipeStatus.PUBLISHED });
        });
        await settle();

        expect(onExit).toHaveBeenCalledWith(expect.objectContaining({ kind: 'published', firstPublish: true }));
    });
});

describe('a published recipe (D1: changes stay on the device until Save changes)', () => {
    it('keeps every change on the device, and no checkpoint reaches the server', async () => {
        const { result, port, drafts } = mount({ recipe: PUBLISHED });

        expect(result.current.hasUnsavedChanges).toBe(false);

        act(() => {
            result.current.setField('description', 'Creamier.');
        });
        act(() => {
            result.current.checkpoint('sectionChange');
            vi.advanceTimersByTime(SERVER_CHECKPOINT_IDLE_MS);
        });
        await settle();

        expect(port.submitExclusive).not.toHaveBeenCalled();
        expect(drafts.saved.at(-1)).toMatchObject({ recipeRef: 'rec_1', baseVersion: 3 });
        expect(result.current.hasUnsavedChanges).toBe(true);
        expect(result.current.saveStatus).toEqual({ kind: 'keptOnDevice', store: 'disk', awaiting: 'saveChanges' });
    });

    it('Save changes sends one update with no status change, then hands off', async () => {
        const { result, port, drafts, onExit } = mount({ recipe: PUBLISHED });

        act(() => {
            result.current.setField('description', 'Creamier.');
        });
        act(() => {
            result.current.saveChanges('');
        });
        await settle();

        expect(port.submitted).toHaveLength(1);
        expect(port.submitted[0]).toMatchObject({ intentKind: 'update', payload: { input: { expectedVersion: 3 } } });
        expect(port.submitted[0]?.payload).not.toHaveProperty('input.status');

        const saved = { ...PUBLISHED, currentVersion: 4 };
        act(() => {
            port.sync(port.lastSeq(), saved);
        });
        await settle();

        expect(onExit).toHaveBeenCalledWith({ kind: 'changesSaved', recipe: saved });
        expect(drafts.discard).toHaveBeenCalledWith('rec_1');
    });

    it('reopens from the device draft with the resume notice; a draft equal to the server shows none', () => {
        const changed = { ...toRecipeFormValues(PUBLISHED), description: 'Creamier.' };
        const memento: DraftMemento = {
            recipeRef: 'rec_1',
            baseVersion: 3,
            values: toDraftValues(changed),
            pendingRebinds: [],
            savedAt: '2026-10-08T09:00:00.000Z',
        };

        expect(mount({ recipe: PUBLISHED, memento }).result.current).toMatchObject({
            resume: { savedAt: '2026-10-08T09:00:00.000Z' },
            values: { description: 'Creamier.' },
        });

        const same = { ...memento, values: toDraftValues(toRecipeFormValues(PUBLISHED)) };
        expect(mount({ recipe: PUBLISHED, memento: same }).result.current.resume).toBeUndefined();
    });

    /** ADR-0058 rule 1: a recipe set back to draft through the API was published, so its device changes resume too. */
    it('a published recipe set back to draft is still published to the editor: its changes wait, and resume', () => {
        const redrafted = { ...PUBLISHED, status: RecipeStatus.DRAFT, firstPublishedAt: '2026-10-01T09:00:00.000Z' };
        const memento: DraftMemento = {
            recipeRef: 'rec_1',
            baseVersion: 3,
            values: toDraftValues({ ...toRecipeFormValues(redrafted), description: 'Creamier.' }),
            pendingRebinds: [],
            savedAt: '2026-10-08T09:00:00.000Z',
        };

        expect(mount({ recipe: redrafted, memento }).result.current).toMatchObject({
            lifecycle: 'published',
            pasteAvailable: false,
            resume: { savedAt: '2026-10-08T09:00:00.000Z' },
        });
    });

    it('⛔ a draft edited from an older version names THAT version, so another device`s save meets a 409', async () => {
        const memento: DraftMemento = {
            recipeRef: 'rec_1',
            baseVersion: 2,
            values: toDraftValues({ ...toRecipeFormValues(PUBLISHED), description: 'Mine.' }),
            pendingRebinds: [],
            savedAt: '2026-10-08T09:00:00.000Z',
        };
        const { result, port } = mount({ recipe: PUBLISHED, memento });

        act(() => {
            result.current.saveChanges('');
        });
        await settle();

        expect(port.submitted[0]).toMatchObject({ payload: { input: { expectedVersion: 2 } } });
    });

    it('takes the status from a newer read of the SAME recipe, and never its content', () => {
        const { result, rerender } = mount({ recipe: NEVER_PUBLISHED });

        act(() => {
            result.current.setField('description', 'Mine.');
        });
        rerender({ seed: { recipe: { ...PUBLISHED, currentVersion: 5, description: 'Theirs.' } } });

        expect(result.current.lifecycle).toBe('published');
        expect(result.current.values.description).toBe('Mine.');
    });
});

describe('409 → conflict (the handled-409 invariant)', () => {
    async function conflicted(serverSnapshot: RecipeSnapshot) {
        const view = mount({ recipe: NEVER_PUBLISHED });

        act(() => {
            view.result.current.setField('description', 'Mine.');
        });
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        const seq = view.port.lastSeq();

        act(() => {
            view.port.park(seq, 409, { kind: 'recipeConflict', server: sideAt(6, serverSnapshot) });
        });
        await settle();

        return { ...view, seq };
    }

    it('opens the conflict view from the parked write`s own sides; a draft has no base, and says so', async () => {
        const { result } = await conflicted({
            ...makeRecipeVersion({ versionNumber: 6 }).snapshot,
            description: 'Theirs.',
        });

        expect(result.current.state).toMatchObject({ status: 'conflict', neverPublished: true, versionsBehind: 6 });
        expect(result.current.state).not.toHaveProperty('base');
        expect(result.current.saveStatus).toEqual({ kind: 'syncFailed', failure: 'conflict' });
    });

    it('overwrite withdraws the parked write and resends the draft at the server`s version', async () => {
        const { result, port, seq } = await conflicted({
            ...makeRecipeVersion({ versionNumber: 6 }).snapshot,
            description: 'Theirs.',
        });

        act(() => {
            result.current.resolutions.overwrite();
        });
        await settle();
        await settle();

        expect(port.withdrawn).toEqual([seq]);
        expect(port.submitted.at(-1)).toMatchObject({
            payload: { input: { description: 'Mine.', expectedVersion: 6 } },
        });
        expect(result.current.state.status).toBe('editing');
    });

    it('keepServer withdraws it, drops the device draft and hands off to the recipe, writing nothing', async () => {
        const { result, port, drafts, onExit, seq } = await conflicted({
            ...makeRecipeVersion({ versionNumber: 6 }).snapshot,
            description: 'Theirs.',
        });
        const before = port.submitted.length;

        act(() => {
            result.current.resolutions.keepServer();
        });
        await settle();

        expect(port.withdrawn).toEqual([seq]);
        expect(port.submitted).toHaveLength(before);
        expect(drafts.discard).toHaveBeenCalledWith('rec_1');
        expect(onExit).toHaveBeenCalledWith({ kind: 'leftForRecipe', recipeId: 'rec_1' });
    });

    it('a phantom 409 (the two sides already agree) is withdrawn and resent at the server version, with no view', async () => {
        const draft = { ...toRecipeFormValues(NEVER_PUBLISHED), description: 'Mine.' };
        const view = mount({ recipe: NEVER_PUBLISHED });

        act(() => {
            view.result.current.setValues(draft);
        });
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        const seq = view.port.lastSeq();

        act(() => {
            view.port.park(seq, 409, {
                kind: 'recipeConflict',
                // The server already holds exactly the draft.
                server: sideAt(6, draftToSnapshot(view.result.current.values, 6)),
            });
        });
        await settle();
        await settle();

        expect(view.result.current.state.status).not.toBe('conflict');
        expect(view.port.withdrawn).toEqual([seq]);
        expect(view.port.submitted.at(-1)).toMatchObject({ payload: { input: { expectedVersion: 6 } } });
    });

    it('a phantom 409 whose withdrawal is refused is reported, and nothing is resent', async () => {
        const draft = { ...toRecipeFormValues(NEVER_PUBLISHED), description: 'Mine.' };
        const view = mount({ recipe: NEVER_PUBLISHED });

        act(() => {
            view.result.current.setValues(draft);
        });
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        const seq = view.port.lastSeq();
        const before = view.port.submitted.length;
        const refusal = new Error('storage');
        view.port.withdraw.mockRejectedValueOnce(refusal);

        act(() => {
            view.port.park(seq, 409, {
                kind: 'recipeConflict',
                server: sideAt(6, draftToSnapshot(view.result.current.values, 6)),
            });
        });
        await settle();
        await settle();

        expect(view.reportError).toHaveBeenCalledWith(refusal, { operation: 'recipeRetry' });
        expect(view.port.submitted).toHaveLength(before);
    });
});

describe('a parked write the cook has to decide on', () => {
    it('reports an unknown create as such, and Retry withdraws it and sends the draft again', async () => {
        const { result, port } = mount();

        typeTitle(result);
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();
        const seq = port.lastSeq();

        act(() => {
            port.park(seq);
        });
        await settle();

        expect(result.current.parked).toEqual({ failure: 'unknown', kind: 'create' });
        expect(result.current.saveStatus).toEqual({ kind: 'syncFailed', failure: 'unknown' });

        act(() => {
            result.current.retry();
        });
        await settle();
        await settle();

        expect(port.withdrawn).toEqual([seq]);
        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['create', 'create']);
        expect(result.current.parked).toBeUndefined();
    });

    it('a Retry whose withdrawal is refused (a drain claimed the record, or storage) is reported, and Retry stays', async () => {
        const { result, port, reportError } = mount();

        typeTitle(result);
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();
        const seq = port.lastSeq();

        act(() => {
            port.park(seq);
        });
        await settle();
        const refusal = new Error(`outbox: refusing to withdraw record ${String(seq)}, which is sending`);
        port.withdraw.mockRejectedValueOnce(refusal);

        act(() => {
            result.current.retry();
        });
        await settle();
        await settle();

        expect(reportError).toHaveBeenCalledWith(refusal, { operation: 'recipeRetry' });
        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['create']);
        expect(result.current.parked).toEqual({ failure: 'unknown', kind: 'create' });
    });
});

describe('discard', () => {
    it('a new recipe: drops the device draft and writes nothing', async () => {
        const { result, port, drafts, onExit } = mount();

        act(() => {
            result.current.setField('description', 'x');
        });
        act(() => {
            vi.advanceTimersByTime(DEVICE_SAVE_IDLE_MS);
        });
        await settle();
        const ref = drafts.saved[0]?.recipeRef;

        act(() => {
            result.current.discard();
        });
        await settle();

        expect(drafts.discard).toHaveBeenCalledWith(ref);
        expect(port.submit).not.toHaveBeenCalled();
        expect(onExit).toHaveBeenCalledWith({ kind: 'discarded' });
    });

    it('a stored draft: deletes it through the outbox, and drops the device draft', async () => {
        const { result, port, drafts, onExit } = mount({ recipe: NEVER_PUBLISHED });

        act(() => {
            result.current.discard();
        });
        await settle();

        expect(port.discarded).toEqual([
            {
                kind: 'entity',
                intent: {
                    entity: 'recipe',
                    intentKind: 'delete',
                    localId: 'rec_1',
                    dependsOn: [],
                    payload: { id: 'rec_1' },
                },
            },
        ]);
        expect(port.submit).not.toHaveBeenCalled();
        expect(drafts.discard).toHaveBeenCalledWith('rec_1');
        expect(onExit).toHaveBeenCalledWith({ kind: 'discarded' });
    });

    it('⛔ a stored draft whose delete storage refuses: the draft stays, the refusal is reported and shown', async () => {
        const { result, port, drafts, onExit, reportError } = mount({ recipe: NEVER_PUBLISHED });
        const refusal = new Error('quota exceeded');

        port.discard.mockRejectedValueOnce(refusal);
        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(drafts.discard).not.toHaveBeenCalled();
        expect(onExit).not.toHaveBeenCalled();
        expect(reportError).toHaveBeenCalledWith(refusal, { operation: 'recipeDiscard' });
        expect(result.current.discardFailed).toBe(true);
    });

    it('⛔ a new recipe whose delete storage refuses: the draft stays, the refusal is reported and shown', async () => {
        const { result, port, drafts, onExit, reportError } = mount();
        const refusal = new Error('quota exceeded');

        act(() => {
            result.current.setField('description', 'x');
        });
        act(() => {
            vi.advanceTimersByTime(DEVICE_SAVE_IDLE_MS);
        });
        await settle();
        port.submitExclusive.mockRejectedValueOnce(refusal);
        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(drafts.discard).not.toHaveBeenCalled();
        expect(onExit).not.toHaveBeenCalled();
        expect(reportError).toHaveBeenCalledWith(refusal, { operation: 'recipeDiscard' });
        expect(result.current.discardFailed).toBe(true);
    });

    it('a published recipe: drops only the device changes and returns to the recipe', async () => {
        const { result, port, drafts, onExit } = mount({ recipe: PUBLISHED });

        act(() => {
            result.current.discard();
        });
        await settle();

        expect(port.submit).not.toHaveBeenCalled();
        expect(drafts.discard).toHaveBeenCalledWith('rec_1');
        expect(onExit).toHaveBeenCalledWith({ kind: 'leftForRecipe', recipeId: 'rec_1' });
    });
});

/**
 * Navigation tells the screen it is leaving synchronously, inside the exit it was handed (React Navigation's
 * `beforeRemove`), and the native screen answers a system Back with the exit checkpoint. That checkpoint reads the
 * hook from the render BEFORE the discard, so the hand-off must close the editor synchronously: otherwise it writes the
 * discarded draft back to the device, and sends a create for a recipe the cook threw away.
 */
describe('after the editor hands off', () => {
    it('a checkpoint from the same tick as Discard writes nothing, to the device or the server', async () => {
        const { result, port, drafts, onExit } = mount();
        onExit.mockImplementation(() => result.current.checkpoint('editorExit'));

        act(() => {
            result.current.setField('title', 'Thrown away');
        });
        act(() => {
            result.current.discard();
        });
        await settle();

        expect(onExit).toHaveBeenCalledWith({ kind: 'discarded' });
        expect(drafts.saved).toEqual([]);
        expect(port.submitted).toEqual([]);
    });
});

describe('the rebind command (ADR-0045), in the lane', () => {
    beforeEach(() => {
        vi.useRealTimers();
    });

    const IDS = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'] as const;
    const REBOUND = '00000000-0000-4000-8000-00000000000f';
    const twoLines = (version: number): RecipeDetail =>
        makeRecipeDetail({
            id: 'rec_1',
            currentVersion: version,
            status: RecipeStatus.DRAFT,
            ingredients: [
                makeIngredientView({ ingredientId: IDS[0], name: 'Olive oil' }),
                makeIngredientView({ ingredientId: IDS[1], name: 'chick', resolutionStatus: 'NEEDS_REVIEW' }),
            ],
        });

    const rebound = (version: number): RecipeDetail => {
        const detail = twoLines(version);

        return {
            ...detail,
            ingredients: [
                detail.ingredients[0]!,
                makeIngredientView({ ingredientId: REBOUND, name: 'Chickpeas', resolutionStatus: 'RESOLVED' }),
            ],
        };
    };

    it('sends to the stored position with the version the draft is built on, and adopts the version it returns', async () => {
        const { result, port } = mount({ recipe: twoLines(3) });
        const send = vi.fn(async () => rebound(4));
        const key = result.current.values.ingredients[1]!.key;

        // ⚠️ Not awaited inside `act`: the command runs from an effect, and `act` holds rendering until its callback ends.
        act(() => {
            void result.current.lineCommand.run(key, send);
        });
        await settle();
        await settle();

        expect(send).toHaveBeenCalledWith({ recipeId: 'rec_1', position: 1, expectedVersion: 3 });
        expect(result.current.values.ingredients[1]).toMatchObject({ key, ingredientId: REBOUND });

        act(() => {
            result.current.setField('description', 'After.');
        });
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();

        expect(port.submitted.at(-1)).toMatchObject({ payload: { input: { expectedVersion: 4 } } });
    });

    it('⛔ waits while a server write is outstanding, then sends at the version that write returned', async () => {
        const { result, port } = mount({ recipe: twoLines(3) });
        const send = vi.fn(async () => rebound(5));

        act(() => {
            result.current.setField('description', 'First.');
        });
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();

        let done = false;
        act(() => {
            void result.current.lineCommand.run(result.current.values.ingredients[1]!.key, send).then(() => {
                done = true;
            });
        });
        await settle();
        expect(send).not.toHaveBeenCalled();

        act(() => {
            port.sync(port.lastSeq(), { ...twoLines(4), description: 'First.' });
        });
        await settle();
        await settle();

        expect(send).toHaveBeenCalledWith({ recipeId: 'rec_1', position: 1, expectedVersion: 4 });
        await settle();
        expect(done).toBe(true);
    });

    it('a command`s 409 opens the conflict view and resends nothing', async () => {
        const { VersionConflictError } = await import('@kitchensink/recipe-service-client');
        const { result, port } = mount({ recipe: twoLines(3) });
        const { snapshot } = makeRecipeVersion({ versionNumber: 6 });
        const send = vi.fn(async () => {
            throw new VersionConflictError(6, 3, 'conflict', {
                server: sideAt(6, { ...snapshot, description: 'Theirs.' }),
            });
        });
        let outcome: unknown;

        act(() => {
            void result.current.lineCommand.run(result.current.values.ingredients[1]!.key, send).then((answer) => {
                outcome = answer;
            });
        });
        await settle();
        await settle();

        expect(outcome).toEqual({ kind: 'conflict' });
        expect(result.current.state.status).toBe('conflict');
        expect(port.submitExclusive).not.toHaveBeenCalled();
    });
});

/**
 * Discard while a write of the recipe is on the wire. REWRITTEN for the owner ruling 2026-10-17, "Don't allow users to
 * delete while saving": the editor used to WAIT for the create's answer (busy confirm, a bound, then a delete queued
 * behind the create), and a create whose reply was then lost left a recipe standing that the cook had been told was
 * gone (review M3). The wait, its bound and the delete-behind-the-create are deleted; the control is disabled while the
 * write is on the wire (`writeInFlight`), and the outbox refuses the Discard too. Where the old tests' coverage went:
 * the create-answers cases are below as "after the write settles"; the bound and the Keep-while-waiting cases have no
 * successor because the state they exercised no longer exists.
 */
describe('discard while a write is on the wire (owner ruling 2026-10-17)', () => {
    const CREATED = makeRecipeDetail({ id: 'rec_x', currentVersion: 1, status: RecipeStatus.DRAFT });

    async function createOnTheWire() {
        const view = mount();
        typeTitle(view.result);
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        const ref = view.port.submitted[0]?.localId ?? '';
        const seq = view.port.lastSeq();

        return { ...view, ref, seq };
    }

    /** The drain claims the create: it is on the wire. The hook re-renders, as the app's context does with the log. */
    async function claimed() {
        const view = await createOnTheWire();

        view.port.claim(view.seq);
        view.rerender({ seed: {} });

        return view;
    }

    it('⛔ writeInFlight is false while the create is only queued (offline is a pause, not a lock)', async () => {
        const { result } = await createOnTheWire();

        expect(result.current.writeInFlight).toBe(false);
    });

    it('⛔ writeInFlight is true while the create is on the wire, and false again once it syncs', async () => {
        const { result, port, seq, rerender } = await claimed();

        expect(result.current.writeInFlight).toBe(true);

        act(() => {
            port.sync(seq, CREATED);
        });
        await settle();
        rerender({ seed: {} });

        expect(result.current.writeInFlight).toBe(false);
    });

    it('⛔ Discard pressed while it is on the wire is declined by the outbox: nothing is queued, nothing finishes', async () => {
        const { result, port, onExit, drafts, reportError, seq } = await claimed();

        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(port.stateOf(seq)).toBe('sending');
        expect(port.submit).not.toHaveBeenCalled();
        expect(port.queued().filter((intent) => intent.intentKind === 'delete')).toEqual([]);
        expect(result.current.discarding).toBe(false);
        expect(result.current.discardFailed).toBe(false);
        expect(onExit).not.toHaveBeenCalled();
        expect(drafts.discard).not.toHaveBeenCalled();
        expect(reportError).not.toHaveBeenCalled();
    });

    /**
     * The refusal can arrive after the cook has left (browser Back while the outbox is asked): the draft stays on the
     * device (the resume notice offers it again), nothing is handed off, and nothing is reported.
     */
    it('⛔ the editor is left while the outbox is asked, and the outbox then refuses: nothing finishes, the draft stays', async () => {
        const { result, port, onExit, drafts, reportError, unmount } = mount({ recipe: NEVER_PUBLISHED });
        let answer: (value: { kind: 'refused'; reason: 'writeInFlight' }) => void = () => undefined;

        port.discard.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    answer = resolve;
                }),
        );
        act(() => {
            result.current.discard();
        });
        await settle();
        unmount();
        await act(async () => {
            answer({ kind: 'refused', reason: 'writeInFlight' });
            await Promise.resolve();
        });
        await settle();

        expect(onExit).not.toHaveBeenCalled();
        expect(drafts.discard).not.toHaveBeenCalled();
        expect(reportError).not.toHaveBeenCalled();
    });

    /**
     * ⛔ THE RACE THE DOMAIN CLOSES. The cook's press passed the editor's own check (the drain had not claimed yet), and
     * the claim landed before the outbox acted. The outbox refuses (`applyDiscard`); the editor keeps the draft, reports
     * nothing (nothing broke: the control was right to be enabled when it was drawn) and leaves `discarding`.
     */
    it('⛔ the outbox refuses a Discard the editor asked for before it knew: nothing finishes, nothing is reported', async () => {
        const { result, port, onExit, drafts, reportError, seq } = await createOnTheWire();

        port.submitExclusive.mockImplementationOnce(async () => {
            port.claim(seq);

            return { kind: 'inFlight' as const, seq };
        });
        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(port.stateOf(seq)).toBe('sending');
        expect(port.queued().filter((intent) => intent.intentKind === 'delete')).toEqual([]);
        expect(result.current.discarding).toBe(false);
        expect(result.current.discardFailed).toBe(false);
        expect(onExit).not.toHaveBeenCalled();
        expect(drafts.discard).not.toHaveBeenCalled();
        expect(reportError).not.toHaveBeenCalled();
    });

    it('⛔ a claim between the editor`s plan and the outbox`s act (a stored draft): the refusal keeps the draft', async () => {
        const { result, port, onExit, drafts, reportError } = mount({ recipe: NEVER_PUBLISHED });

        port.discard.mockResolvedValueOnce({ kind: 'refused', reason: 'writeInFlight' });
        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(result.current.discarding).toBe(false);
        expect(onExit).not.toHaveBeenCalled();
        expect(drafts.discard).not.toHaveBeenCalled();
        expect(reportError).not.toHaveBeenCalled();
    });

    it('⛔ after the create syncs, Discard deletes the recipe by the id it got and closes', async () => {
        const { result, port, onExit, drafts, ref, seq, rerender } = await claimed();

        act(() => {
            port.sync(seq, CREATED);
        });
        await settle();
        rerender({ seed: {} });
        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(port.submit).not.toHaveBeenCalled();
        expect(port.discarded).toEqual([
            {
                kind: 'entity',
                intent: {
                    entity: 'recipe',
                    intentKind: 'delete',
                    localId: 'rec_x',
                    dependsOn: [],
                    payload: { id: 'rec_x' },
                },
            },
        ]);
        // The outbox's draft observer moved the draft to the server id on the same answer, so that key is the one to drop.
        expect(drafts.discarded).toContain('rec_x');
        expect(ref).not.toBe('rec_x');
        expect(onExit).toHaveBeenCalledWith({ kind: 'discarded' });
    });

    /**
     * ⛔ THE UNKNOWN OUTCOME. The reply is lost, the create parks with no status and the control comes back. A Discard
     * then withdraws the create (nothing can name a copy the server may hold: a create carries no client id, ADR-0057),
     * and the confirm says the recipe may already be saved (`discardMayLeaveServerCopy`). Nothing waits for ever.
     */
    it('⛔ the create parks with an UNKNOWN outcome: the control comes back, Discard withdraws it and warns', async () => {
        const { result, port, onExit, drafts, ref, seq, rerender } = await claimed();

        act(() => {
            port.park(seq);
        });
        await settle();
        rerender({ seed: {} });

        expect(result.current.writeInFlight).toBe(false);
        expect(result.current.discardMayLeaveServerCopy).toBe(true);

        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(port.discarded).toEqual([{ kind: 'parkedWrite', seq }]);
        expect(port.queued()).toEqual([]);
        expect(drafts.discarded).toEqual([ref]);
        expect(onExit).toHaveBeenCalledWith({ kind: 'discarded' });
    });

    it('the create is refused (400): the control comes back, and Discard withdraws it with no warning owed', async () => {
        const { result, port, onExit, seq, rerender } = await claimed();

        act(() => {
            port.park(seq, 400);
        });
        await settle();
        rerender({ seed: {} });

        expect(result.current.writeInFlight).toBe(false);
        expect(result.current.discardMayLeaveServerCopy).toBe(false);

        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(port.discarded).toEqual([{ kind: 'parkedWrite', seq }]);
        expect(onExit).toHaveBeenCalledWith({ kind: 'discarded' });
    });

    it('⛔ the editor is left while the outbox is asked (browser Back): the Discard finishes with no hand-off', async () => {
        const { result, port, onExit, drafts, ref, unmount } = await createOnTheWire();
        let answer: (value: { kind: 'queued'; seq: number }) => void = () => undefined;

        port.submitExclusive.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    answer = resolve;
                }),
        );
        act(() => {
            result.current.discard();
        });
        await settle();
        unmount();
        await act(async () => {
            answer({ kind: 'queued', seq: 1 });
            await Promise.resolve();
        });
        await settle();

        expect(drafts.discarded).toEqual([ref]);
        expect(onExit).not.toHaveBeenCalled();
    });

    it('a create still queued (not on the wire): both go at once, and nothing is left to send', async () => {
        const view = await createOnTheWire();

        act(() => {
            view.result.current.discard();
        });
        await settle();
        await settle();

        expect(view.port.queued()).toEqual([]);
        expect(view.port.submit).not.toHaveBeenCalled();
        expect(view.onExit).toHaveBeenCalledWith({ kind: 'discarded' });
    });

    it('⛔ a stored recipe`s update on the wire disables Discard too, and an unknown outcome re-enables it', async () => {
        const { result, port, rerender } = mount({ recipe: NEVER_PUBLISHED });

        act(() => {
            result.current.setField('title', 'Renamed');
        });
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();
        const seq = port.lastSeq();

        port.claim(seq);
        rerender({ seed: { recipe: NEVER_PUBLISHED } });
        expect(result.current.writeInFlight).toBe(true);

        act(() => {
            port.park(seq);
        });
        await settle();
        rerender({ seed: { recipe: NEVER_PUBLISHED } });
        expect(result.current.writeInFlight).toBe(false);
    });
});

/** A complete recipe's values, so Publish passes the gate. */
function complete(): ReturnType<typeof toRecipeFormValues> {
    return toRecipeFormValues(makeRecipeDetail({ id: 'rec_c', status: RecipeStatus.DRAFT }));
}

/**
 * Publish pressed while a checkpoint's write is on the wire (finding 3). The editor keeps one write in flight, so the
 * Publish waits for the answer. It must not wait INVISIBLY — the bar reads finishing — and it must not publish a draft
 * the cook changed in the meantime without checking it again.
 */
describe('Publish while a checkpoint is on the wire', () => {
    async function publishBehindTheCreate() {
        const view = mount();

        act(() => {
            view.result.current.setValues(complete());
        });
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        const createSeq = view.port.lastSeq();
        view.port.claim(createSeq);

        let outcome: unknown;
        act(() => {
            outcome = view.result.current.publish('');
        });
        await settle();

        return { ...view, createSeq, outcome };
    }

    const created = (): RecipeDetail =>
        makeRecipeDetail({ id: 'rec_c', currentVersion: 1, status: RecipeStatus.DRAFT });

    it('shows the bar as finishing while the Publish waits, and a second press is busy', async () => {
        const { result, port } = await publishBehindTheCreate();

        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['create']);
        expect(result.current.state.status).toBe('finishing');

        let again: unknown;
        act(() => {
            again = result.current.publish('');
        });

        expect(again).toEqual({ kind: 'busy' });
    });

    it('publishes once the create answers, with an update that names the create`s version', async () => {
        const { result, port, createSeq } = await publishBehindTheCreate();

        act(() => {
            port.sync(createSeq, created());
        });
        await settle();
        await settle();

        expect(port.submitted.at(-1)).toMatchObject({
            intentKind: 'update',
            payload: { input: { status: 'published', expectedVersion: 1 } },
        });
        expect(result.current.state.status).toBe('finishing');
    });

    it('⛔ checks the draft again when it runs: a draft emptied meanwhile is refused like any Publish', async () => {
        const { result, port, createSeq } = await publishBehindTheCreate();

        act(() => {
            result.current.setField('steps', []);
        });
        act(() => {
            port.sync(createSeq, created());
        });
        await settle();
        await settle();

        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['create']);
        expect(errorsOf(result)).toMatchObject({ steps: 'stepsRequired' });
        expect(result.current.publishAttempted).toBe(true);
        expect(result.current.state.status).toBe('editing');
    });

    it('stops finishing when the write it waits for parks: the cook decides, and nothing publishes behind them', async () => {
        const { result, port, createSeq } = await publishBehindTheCreate();

        act(() => {
            port.park(createSeq);
        });
        await settle();

        expect(result.current.state.status).toBe('editing');
        expect(result.current.parked).toEqual({ failure: 'unknown', kind: 'create' });
        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['create']);

        // The cook's Retry sends the draft again; the Publish that waited behind the parked write does not come back.
        act(() => {
            result.current.retry();
        });
        await settle();
        await settle();
        act(() => {
            port.sync(port.lastSeq(), created());
        });
        await settle();
        await settle();

        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['create', 'create']);
        expect(result.current.state.status).toBe('editing');
    });
});

/**
 * Paste and the create (findings 7 and 8; owner D10 as amended 2026-10-09). Paste is offered until the first publish.
 * A pasted line keeps its source only while the create has not been SUBMITTED, and a paste still joining holds the
 * create, so no line joins a draft whose create already went out.
 */
describe('paste and the create', () => {
    it('a pasted line keeps its source until the create is submitted, not until it answers', async () => {
        const { result, port } = mount();

        typeTitle(result);
        expect(result.current.pasteKeepsSource).toBe(true);

        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();
        port.claim(port.lastSeq());

        expect(result.current.recipeId).toBeUndefined();
        expect(result.current.pasteKeepsSource).toBe(false);
        expect(result.current.pasteAvailable).toBe(true);
    });

    it('holds the create while a paste is joining, and sends it at the next checkpoint once the paste is done', async () => {
        const { result, port, rerender } = mount();

        rerender({ seed: {}, pastePending: true });
        typeTitle(result);
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();
        expect(port.submitExclusive).not.toHaveBeenCalled();

        rerender({ seed: {}, pastePending: false });
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();
        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['create']);
    });

    it('holds the create while the shared paste hold says a paste is joining, read when the checkpoint runs', async () => {
        const hold = createHold();
        const { result, port } = mount({}, hold);

        hold.set(true);
        typeTitle(result);
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();
        expect(port.submitExclusive).not.toHaveBeenCalled();

        // No render in between: the hold is read when the checkpoint runs, not copied into the editor's state.
        // REWRITTEN for A-021: letting go of the hold now runs the checkpoint it deferred, so the create goes out at the
        // release (the next section change used to send it). One create, not two: the release IS the checkpoint.
        act(() => {
            hold.set(false);
        });
        await settle();
        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['create']);
    });

    /**
     * A-021: a paste whose lines join as no rows leaves the draft as it was, so nothing re-arms the idle timer; the create
     * the hold deferred then waited for the next blur, section change or exit. Letting go of the hold runs the checkpoint.
     */
    it('⛔ creates a titled draft when the hold lets go, though the paste joined no rows and the draft did not change', async () => {
        const hold = createHold();
        const { result, port } = mount({}, hold);

        typeTitle(result);
        hold.set(true);
        act(() => {
            result.current.checkpoint('fieldBlur');
        });
        await settle();
        expect(port.submitExclusive).not.toHaveBeenCalled();

        // The paste's lines joined nothing: no draft change, only the release.
        act(() => {
            hold.set(false);
        });
        await settle();

        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['create']);
    });

    it('does not create from a release while the draft is below the floor (no title)', async () => {
        const hold = createHold();
        const { port } = mount({}, hold);

        hold.set(true);
        act(() => {
            hold.set(false);
        });
        await settle();

        expect(port.submitExclusive).not.toHaveBeenCalled();
    });

    /**
     * Owner ruling 2026-10-13 (plan 2026-10-15-011): a parse takes as long as it takes, so the app going to the
     * background lets the create through though a paste is still joining. The lines that join after it are authored
     * lines (D10), and the hold letting go later does not send a second create.
     */
    it('⛔ creates the draft when the app goes to the background mid-paste, and the later lines keep no source', async () => {
        const hold = createHold();
        const { result, port } = mount({}, hold);

        typeTitle(result);
        hold.set(true);
        act(() => {
            result.current.checkpoint('appHidden');
        });
        await settle();
        port.claim(port.lastSeq());

        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['create']);
        expect(result.current.pasteKeepsSource).toBe(false);

        act(() => {
            hold.set(false);
        });
        await settle();

        expect(port.submitted.filter((intent) => intent.intentKind === 'create')).toHaveLength(1);
    });

    it('a published recipe offers no paste', () => {
        const { result } = mount({ recipe: PUBLISHED });

        expect(result.current.pasteAvailable).toBe(false);
    });
});

/**
 * A food re-picked on a PUBLISHED recipe waits for Save changes (owner D1; blueprint A3's `pendingRebinds`; finding 6).
 * Sending it at once made a version before the cook said they were done, and Discard could not take it back. Held, it
 * is shown on the line at once, kept in the device draft, drained through the rebind command (which teaches, ADR-0045)
 * when the cook presses Save changes — and only then is the Save changes update sent.
 */
describe('a re-pick on a published recipe waits for Save changes', () => {
    beforeEach(() => {
        vi.useRealTimers();
    });

    const IDS = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'] as const;
    const REBOUND = '00000000-0000-4000-8000-00000000000f';
    const TARGET = { kind: 'catalogFood', foodId: '00000000-0000-4000-8000-0000000000aa' } as const;
    const BINDING = {
        ingredientId: REBOUND,
        name: 'Chickpeas',
        isUserEntered: false,
        resolutionStatus: 'RESOLVED',
    } as const;
    const published = (version: number, second: string = IDS[1]): RecipeDetail =>
        makeRecipeDetail({
            id: 'rec_1',
            currentVersion: version,
            status: RecipeStatus.PUBLISHED,
            ingredients: [
                makeIngredientView({ ingredientId: IDS[0], name: 'Olive oil' }),
                makeIngredientView({ ingredientId: second, name: second === REBOUND ? 'Chickpeas' : 'chick' }),
            ],
        });

    function holdOnSecondLine(view: ReturnType<typeof mount>): IngredientLineKey {
        const key = view.result.current.values.ingredients[1]!.key;

        act(() => {
            view.result.current.lineCommand.hold({ lineKey: key, target: TARGET }, BINDING);
        });

        return key;
    }

    it('holds it: the line shows the new food, nothing is sent, and the device draft keeps it', async () => {
        const view = mount({ recipe: published(3) });

        expect(view.result.current.lineCommand.holdsRebinds).toBe(true);
        const key = holdOnSecondLine(view);
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, DEVICE_SAVE_IDLE_MS + 20));
        });

        expect(view.result.current.values.ingredients[1]).toMatchObject({ key, ingredientId: REBOUND });
        expect(view.rebindLine).not.toHaveBeenCalled();
        expect(view.port.submitExclusive).not.toHaveBeenCalled();
        expect(view.drafts.saved.at(-1)?.pendingRebinds).toEqual([{ lineKey: key, target: TARGET }]);
        expect(view.result.current.hasUnsavedChanges).toBe(true);
    });

    it('a second re-pick of the same line replaces the first', async () => {
        const view = mount({ recipe: published(3) });
        const key = holdOnSecondLine(view);
        const other = { kind: 'name', name: 'garbanzo beans' } as const;

        act(() => {
            view.result.current.lineCommand.hold({ lineKey: key, target: other }, BINDING);
        });
        act(() => {
            view.result.current.checkpoint('fieldBlur');
        });
        await settle();

        expect(view.drafts.saved.at(-1)?.pendingRebinds).toEqual([{ lineKey: key, target: other }]);
    });

    it('Discard takes it back: no rebind, no recipe write', async () => {
        const view = mount({ recipe: published(3) });
        holdOnSecondLine(view);

        act(() => {
            view.result.current.discard();
        });
        await settle();

        expect(view.rebindLine).not.toHaveBeenCalled();
        expect(view.port.submit).not.toHaveBeenCalled();
        expect(view.port.submitExclusive).not.toHaveBeenCalled();
        expect(view.onExit).toHaveBeenCalledWith({ kind: 'leftForRecipe', recipeId: 'rec_1' });
    });

    it('Save changes drains it through the rebind command, then sends ONE update at the version it returned', async () => {
        const view = mount({ recipe: published(3) });
        const key = holdOnSecondLine(view);
        view.rebindLine.mockImplementation(async () => published(4, REBOUND));
        act(() => {
            view.result.current.setField('description', 'Smokier.');
        });

        act(() => {
            view.result.current.saveChanges('');
        });
        await settle();
        await settle();

        expect(view.rebindLine).toHaveBeenCalledTimes(1);
        expect(view.rebindLine).toHaveBeenCalledWith({ recipeId: 'rec_1', position: 1, expectedVersion: 3 }, TARGET);
        expect(view.port.submitted).toHaveLength(1);
        expect(view.port.submitted[0]).toMatchObject({
            intentKind: 'update',
            payload: { input: { description: 'Smokier.', expectedVersion: 4 } },
        });
        expect(view.result.current.state.status).toBe('finishing');
        expect(view.result.current.values.ingredients[1]).toMatchObject({ key, ingredientId: REBOUND });

        const saved = { ...published(5, REBOUND), description: 'Smokier.' };
        act(() => {
            view.port.sync(view.port.lastSeq(), saved);
        });
        await settle();

        expect(view.onExit).toHaveBeenCalledWith({ kind: 'changesSaved', recipe: saved });
    });

    it('Save changes with only a re-pick sends the rebind and no update, then hands off', async () => {
        const view = mount({ recipe: published(3) });
        holdOnSecondLine(view);
        view.rebindLine.mockImplementation(async () => published(4, REBOUND));

        act(() => {
            view.result.current.saveChanges('');
        });
        await settle();
        await settle();

        expect(view.rebindLine).toHaveBeenCalledTimes(1);
        expect(view.port.submitExclusive).not.toHaveBeenCalled();
        expect(view.onExit).toHaveBeenCalledWith({ kind: 'changesSaved', recipe: published(4, REBOUND) });
    });

    it('a held re-pick whose line the cook removed is never sent', async () => {
        const view = mount({ recipe: published(3) });
        const key = holdOnSecondLine(view);
        act(() => {
            view.result.current.setValues({
                ...view.result.current.values,
                ingredients: view.result.current.values.ingredients.filter((line) => line.key !== key),
            });
        });

        act(() => {
            view.result.current.saveChanges('');
        });
        await settle();
        await settle();

        expect(view.rebindLine).not.toHaveBeenCalled();
        expect(view.port.submitted).toHaveLength(1);
    });

    it('⛔ a re-pick stays in the device draft until its rebind answers: a leave mid-drain keeps it', async () => {
        const view = mount({ recipe: published(3) });
        const key = holdOnSecondLine(view);
        view.rebindLine.mockReturnValue(new Promise(() => undefined));

        act(() => {
            view.result.current.saveChanges('');
        });
        await settle();
        expect(view.rebindLine).toHaveBeenCalledTimes(1);

        act(() => {
            view.result.current.checkpoint('editorExit');
        });
        await settle();

        expect(view.drafts.saved.at(-1)?.pendingRebinds).toEqual([{ lineKey: key, target: TARGET }]);
    });

    it('a re-pick back to the food the server holds is dropped: it would make a version that changes nothing', async () => {
        const view = mount({ recipe: published(3) });
        const key = holdOnSecondLine(view);
        const original = view.result.current.values.ingredients[1];
        act(() => {
            view.result.current.lineCommand.hold(
                { lineKey: key, target: { kind: 'name', name: 'chick' } },
                { ingredientId: IDS[1], name: 'chick', isUserEntered: false },
            );
        });
        act(() => {
            view.result.current.setField('description', 'Other change.');
        });

        act(() => {
            view.result.current.saveChanges('');
        });
        await settle();
        await settle();

        expect(original).toBeDefined();
        expect(view.rebindLine).not.toHaveBeenCalled();
        expect(view.port.submitted).toHaveLength(1);
    });

    it('a rebind that fails stops the save: no update is sent, the re-pick is kept, and Retry runs the save again', async () => {
        const view = mount({ recipe: published(3) });
        holdOnSecondLine(view);
        view.rebindLine.mockRejectedValueOnce(new Error('offline'));

        act(() => {
            view.result.current.saveChanges('');
        });
        await settle();
        await settle();

        expect(view.port.submitExclusive).not.toHaveBeenCalled();
        expect(view.result.current.state.status).toBe('editing');
        expect(view.result.current.parked).toEqual({ failure: 'transient', kind: 'update' });

        view.rebindLine.mockImplementation(async () => published(4, REBOUND));
        act(() => {
            view.result.current.retry();
        });
        await settle();
        await settle();

        expect(view.rebindLine).toHaveBeenCalledTimes(2);
        expect(view.onExit).toHaveBeenCalledWith({ kind: 'changesSaved', recipe: published(4, REBOUND) });
    });

    it('reopens with the re-picks the device draft kept, and Save changes sends them', async () => {
        const recipe = published(3);
        const values = toRecipeFormValues(recipe);
        const key = values.ingredients[1]!.key;
        const memento: DraftMemento = {
            recipeRef: 'rec_1',
            baseVersion: 3,
            values: toDraftValues({
                ...values,
                ingredients: values.ingredients.map((line) => (line.key === key ? { ...line, ...BINDING } : line)),
            }),
            pendingRebinds: [{ lineKey: key, target: TARGET }],
            savedAt: '2026-10-09T11:00:00.000Z',
        };
        const view = mount({ recipe, memento });
        view.rebindLine.mockImplementation(async () => published(4, REBOUND));

        act(() => {
            view.result.current.saveChanges('');
        });
        await settle();
        await settle();

        expect(view.rebindLine).toHaveBeenCalledWith({ recipeId: 'rec_1', position: 1, expectedVersion: 3 }, TARGET);
    });

    it('a never-published draft does not hold: its re-pick runs at once (it makes no version, ADR-0058)', () => {
        const { result } = mount({ recipe: { ...published(3), status: RecipeStatus.DRAFT } });

        expect(result.current.lineCommand.holdsRebinds).toBe(false);
    });
});

/**
 * CHARACTERIZATION, written before the editor was split into a pure state core (staff-code-quality REACT-26/REACT-18):
 * behaviour no test above pinned, recorded as it was so the refactor provably keeps it.
 */
describe('characterization: the conflict view`s other exits', () => {
    async function conflictedOver(description: string) {
        const view = mount({ recipe: NEVER_PUBLISHED });

        act(() => {
            view.result.current.setField('description', 'Mine.');
        });
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        const seq = view.port.lastSeq();

        act(() => {
            view.port.park(seq, 409, {
                kind: 'recipeConflict',
                server: sideAt(6, { ...makeRecipeVersion({ versionNumber: 6 }).snapshot, description }),
            });
        });
        await settle();

        return { ...view, seq };
    }

    it('Discard and close withdraws the parked write, drops the device draft and returns to the recipe', async () => {
        const { result, port, drafts, onExit, seq } = await conflictedOver('Theirs.');
        const before = port.submitted.length;

        act(() => {
            result.current.discardAndClose();
        });
        await settle();

        expect(port.withdrawn).toEqual([seq]);
        expect(port.submitted).toHaveLength(before);
        expect(drafts.discard).toHaveBeenCalledWith('rec_1');
        expect(onExit).toHaveBeenCalledWith({ kind: 'leftForRecipe', recipeId: 'rec_1' });
        expect(result.current.state.status).toBe('done');
    });

    it('Discard and close still returns to the recipe when the withdrawal is refused, and reports it', async () => {
        const { result, port, onExit, reportError } = await conflictedOver('Theirs.');
        const refusal = new Error('storage');
        port.withdraw.mockRejectedValueOnce(refusal);

        act(() => {
            result.current.discardAndClose();
        });
        await settle();

        expect(reportError).toHaveBeenCalledWith(refusal, { operation: 'recipeDiscard' });
        expect(onExit).toHaveBeenCalledWith({ kind: 'leftForRecipe', recipeId: 'rec_1' });
    });

    it('setMergeSelections records the choice, and merge resends the composed draft at the server version', async () => {
        const { result, port, seq } = await conflictedOver('Theirs.');

        act(() => {
            result.current.resolutions.setMergeSelections({ description: 'theirs' });
        });
        expect(result.current.state).toMatchObject({ status: 'conflict', mergeSelections: { description: 'theirs' } });

        act(() => {
            result.current.resolutions.merge({ description: 'theirs' });
        });
        await settle();
        await settle();

        expect(port.withdrawn).toEqual([seq]);
        expect(port.submitted.at(-1)).toMatchObject({
            payload: { input: { description: 'Theirs.', expectedVersion: 6 } },
        });
        expect(result.current.values.description).toBe('Theirs.');
        expect(result.current.state.status).toBe('editing');
    });

    it('a resolution pressed while another is on its way is ignored, and the view says it is resolving', async () => {
        const { result, port } = await conflictedOver('Theirs.');
        port.withdraw.mockImplementationOnce(() => new Promise(() => undefined));

        act(() => {
            result.current.resolutions.overwrite();
        });
        expect(result.current.state).toMatchObject({ status: 'conflict', isResolving: true });

        act(() => {
            result.current.resolutions.keepServer();
        });
        await settle();

        expect(port.withdraw).toHaveBeenCalledTimes(1);
    });

    it('a withdrawal that fails leaves the conflict open and no longer resolving', async () => {
        const { result, port } = await conflictedOver('Theirs.');
        port.withdraw.mockRejectedValueOnce(new Error('storage'));

        act(() => {
            result.current.resolutions.overwrite();
        });
        await settle();
        await settle();

        expect(result.current.state).toMatchObject({ status: 'conflict', isResolving: false });
    });

    it('a conflict from a Publish keeps publishing when the cook overwrites', async () => {
        const view = mount({ recipe: NEVER_PUBLISHED });

        act(() => {
            view.result.current.setValues({ ...complete(), description: 'Mine.' });
        });
        act(() => {
            view.result.current.publish('');
        });
        await settle();
        act(() => {
            view.port.park(view.port.lastSeq(), 409, {
                kind: 'recipeConflict',
                server: sideAt(6, { ...makeRecipeVersion({ versionNumber: 6 }).snapshot, description: 'Theirs.' }),
            });
        });
        await settle();
        expect(view.result.current.state.status).toBe('conflict');

        act(() => {
            view.result.current.resolutions.overwrite();
        });
        await settle();
        await settle();

        expect(view.port.submitted.at(-1)).toMatchObject({
            payload: { input: { status: 'published', expectedVersion: 6 } },
        });
        expect(view.result.current.state.status).toBe('finishing');
    });
});

describe('characterization: a write parked in an earlier session', () => {
    function withEarlierParked(status?: number) {
        const view = mount({ recipe: NEVER_PUBLISHED });

        // A record the outbox holds, not only a projected failure: the fake's log is the real one.
        const seq = view.port.parkEarlier(
            { entity: 'recipe', intentKind: 'update', localId: 'rec_1', dependsOn: [], payload: { id: 'rec_1' } },
            status,
        );
        view.rerender({ seed: { recipe: NEVER_PUBLISHED } });

        return { ...view, seq };
    }

    it('stands in the lane: it shows as parked, and a checkpoint writes the device draft but sends nothing', async () => {
        const { result, port, drafts } = withEarlierParked(503);

        expect(result.current.parked).toEqual({ failure: 'transient', kind: 'update' });

        act(() => {
            result.current.setField('description', 'Mine.');
        });
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();

        expect(port.submitExclusive).not.toHaveBeenCalled();
        expect(drafts.saved.at(-1)).toMatchObject({ recipeRef: 'rec_1', values: { description: 'Mine.' } });
        expect(result.current.saveStatus).toEqual({ kind: 'syncFailed', failure: 'transient' });
    });

    it('Retry withdraws it and sends the draft again', async () => {
        const { result, port, seq } = withEarlierParked(503);

        act(() => {
            result.current.setField('description', 'Mine.');
        });
        act(() => {
            result.current.retry();
        });
        await settle();
        await settle();

        expect(port.withdrawn).toEqual([seq]);
        expect(port.submitted.at(-1)).toMatchObject({
            intentKind: 'update',
            payload: { input: { description: 'Mine.', expectedVersion: 3 } },
        });
    });

    it('Retry with nothing parked does nothing', async () => {
        const { result, port } = mount({ recipe: NEVER_PUBLISHED });

        act(() => {
            result.current.retry();
        });
        await settle();

        expect(port.withdraw).not.toHaveBeenCalled();
        expect(port.submitExclusive).not.toHaveBeenCalled();
    });
});

describe('characterization: the device draft', () => {
    it('a device write that fails says so', async () => {
        const { result, drafts } = mount();
        vi.mocked(drafts.save).mockRejectedValueOnce(new Error('disk full'));

        act(() => {
            result.current.setField('description', 'Creamy.');
        });
        act(() => {
            vi.advanceTimersByTime(DEVICE_SAVE_IDLE_MS);
        });
        await settle();
        await settle();

        expect(result.current.saveStatus).toEqual({ kind: 'deviceFailed' });
    });

    it('a submit the outbox refuses to take marks the device copy failed', async () => {
        const { result, port } = mount();
        port.submitExclusive.mockRejectedValueOnce(new Error('journal'));

        typeTitle(result);
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();
        await settle();

        expect(result.current.saveStatus).toEqual({ kind: 'deviceFailed' });
    });

    it('a published recipe edited back to what the server holds drops its device draft and reads saved', async () => {
        const { result, drafts } = mount({ recipe: PUBLISHED });
        const original = result.current.values.description;

        act(() => {
            result.current.setField('description', 'Creamier.');
        });
        act(() => {
            result.current.checkpoint('fieldBlur');
        });
        await settle();
        act(() => {
            result.current.setField('description', original);
        });
        act(() => {
            result.current.checkpoint('fieldBlur');
        });
        await settle();

        expect(drafts.discard).toHaveBeenCalledWith('rec_1');
        expect(result.current.saveStatus).toEqual({ kind: 'saved' });
        expect(result.current.hasUnsavedChanges).toBe(false);
    });

    it('Save changes on a published recipe with nothing changed sends nothing and stays open', async () => {
        const { result, port, onExit } = mount({ recipe: PUBLISHED });

        let outcome: unknown;
        act(() => {
            outcome = result.current.saveChanges('');
        });
        await settle();

        expect(outcome).toEqual({ kind: 'send' });
        expect(port.submitExclusive).not.toHaveBeenCalled();
        expect(onExit).not.toHaveBeenCalled();
        expect(result.current.state.status).toBe('editing');
    });

    it('a parked update that is not a conflict shows its class, and a Publish behind it does not run', async () => {
        const { result, port } = mount({ recipe: NEVER_PUBLISHED });

        act(() => {
            result.current.setValues({ ...complete(), description: 'Mine.' });
        });
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();
        const seq = port.lastSeq();
        port.claim(seq);
        act(() => {
            result.current.publish('');
        });
        await settle();
        act(() => {
            port.park(seq, 400);
        });
        await settle();

        expect(result.current.parked).toEqual({ failure: 'terminal', kind: 'update' });
        expect(result.current.state.status).toBe('editing');
        expect(port.submitted).toHaveLength(1);
    });
});

describe('characterization: the rebind command`s other answers', () => {
    beforeEach(() => {
        vi.useRealTimers();
    });

    const IDS = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'] as const;
    const twoLines = (version: number): RecipeDetail =>
        makeRecipeDetail({
            id: 'rec_1',
            currentVersion: version,
            status: RecipeStatus.DRAFT,
            ingredients: [
                makeIngredientView({ ingredientId: IDS[0], name: 'Olive oil' }),
                makeIngredientView({ ingredientId: IDS[1], name: 'chick' }),
            ],
        });

    async function run(view: ReturnType<typeof mount>, key: IngredientLineKey, send: () => Promise<RecipeDetail>) {
        let outcome: unknown;

        act(() => {
            void view.result.current.lineCommand.run(key, send).then((answer) => {
                outcome = answer;
            });
        });
        await settle();
        await settle();
        await settle();

        return outcome;
    }

    it('exposes the stored lines` keys, and none for a line added this session', () => {
        const view = mount({ recipe: twoLines(3) });

        expect(view.result.current.lineCommand.persistedKeys).toEqual(
            view.result.current.values.ingredients.map((line) => line.key),
        );
    });

    /**
     * A link names a line by (version, stored position); only the editor knows which version its keys were seeded at,
     * so it is the one that answers (`lineKeyAt`). It must never open a different line than the link meant.
     */
    describe('lineKeyAt — an arrival’s address', () => {
        it('answers the key at that stored position for the version the editor was seeded at', () => {
            const view = mount({ recipe: twoLines(3) });
            const lines = view.result.current.values.ingredients;

            expect(view.result.current.lineKeyAt({ version: 3, position: 1 })).toBe(lines[1]!.key);
            expect(view.result.current.lineKeyAt({ version: 3, position: 0 })).toBe(lines[0]!.key);
        });

        it('answers nothing for another version or a position past the end', () => {
            const view = mount({ recipe: twoLines(3) });

            expect(view.result.current.lineKeyAt({ version: 2, position: 1 })).toBeUndefined();
            expect(view.result.current.lineKeyAt({ version: 4, position: 1 })).toBeUndefined();
            expect(view.result.current.lineKeyAt({ version: 3, position: 2 })).toBeUndefined();
        });

        it('a device draft edited from an older version answers for THAT version only', () => {
            const server = twoLines(3);
            const memento: DraftMemento = {
                recipeRef: 'rec_1',
                baseVersion: 2,
                values: toDraftValues({
                    ...toRecipeFormValues(server),
                    ingredients: toRecipeFormValues(server).ingredients.map((line, index) => ({
                        ...line,
                        key: seedLineKey(2, index),
                    })),
                    description: 'Mine.',
                }),
                pendingRebinds: [],
                savedAt: '2026-10-08T09:00:00.000Z',
            };
            const view = mount({ recipe: server, memento });

            expect(view.result.current.lineKeyAt({ version: 3, position: 0 })).toBeUndefined();
            expect(view.result.current.lineKeyAt({ version: 2, position: 0 })).toBe(seedLineKey(2, 0));
        });

        it('answers nothing before the server holds the recipe', () => {
            const view = mount({});

            expect(view.result.current.lineKeyAt({ version: 1, position: 0 })).toBeUndefined();
        });
    });

    it('a line the server does not store fails without a send', async () => {
        const view = mount({ recipe: twoLines(3) });
        const send = vi.fn(async () => twoLines(4));

        const outcome = await run(view, 'n:fresh' as IngredientLineKey, send);

        expect(outcome).toEqual({ kind: 'failed' });
        expect(send).not.toHaveBeenCalled();
    });

    it('an answer more than one version on is not adopted: the draft and the version stay', async () => {
        const view = mount({ recipe: twoLines(3) });
        const key = view.result.current.values.ingredients[1]!.key;

        const outcome = await run(view, key, async () => ({ ...twoLines(5) }));

        expect(outcome).toEqual({ kind: 'failed' });
        act(() => {
            view.result.current.setField('description', 'After.');
        });
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        expect(view.port.submitted.at(-1)).toMatchObject({ payload: { input: { expectedVersion: 3 } } });
    });

    it('a refusal whose sides already agree adopts the server`s version and fails, with no conflict view', async () => {
        const { VersionConflictError } = await import('@kitchensink/recipe-service-client');
        const view = mount({ recipe: twoLines(3) });
        const key = view.result.current.values.ingredients[1]!.key;
        const agreeing = sideAt(7, draftToSnapshot(view.result.current.values, 7));

        const outcome = await run(view, key, async () => {
            throw new VersionConflictError(7, 3, 'conflict', { server: agreeing });
        });

        expect(outcome).toEqual({ kind: 'failed' });
        expect(view.result.current.state.status).toBe('editing');
        act(() => {
            view.result.current.setField('description', 'After.');
        });
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        expect(view.port.submitted.at(-1)).toMatchObject({ payload: { input: { expectedVersion: 7 } } });
    });

    it('a command that throws something else fails', async () => {
        const view = mount({ recipe: twoLines(3) });
        const key = view.result.current.values.ingredients[1]!.key;

        expect(await run(view, key, async () => Promise.reject(new Error('offline')))).toEqual({ kind: 'failed' });
    });

    it('a command waiting behind a write that meets a conflict is not sent while the conflict stands', async () => {
        const view = mount({ recipe: twoLines(3) });
        const key = view.result.current.values.ingredients[1]!.key;
        const send = vi.fn(async () => twoLines(4));

        act(() => {
            view.result.current.setField('description', 'Mine.');
        });
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        let outcome: unknown;
        act(() => {
            void view.result.current.lineCommand.run(key, send).then((answer) => {
                outcome = answer;
            });
        });
        await settle();
        act(() => {
            view.port.park(view.port.lastSeq(), 409, {
                kind: 'recipeConflict',
                server: sideAt(6, { ...makeRecipeVersion({ versionNumber: 6 }).snapshot, description: 'Theirs.' }),
            });
        });
        await settle();
        await settle();

        // The parked write still holds the lane, so the command waits (unanswered) until a resolution clears it.
        expect(outcome).toBeUndefined();
        expect(send).not.toHaveBeenCalled();
        expect(view.result.current.state.status).toBe('conflict');
    });

    it('a pick while the conflict view is open is answered `conflict` at once', async () => {
        const view = mount({ recipe: twoLines(3) });
        const key = view.result.current.values.ingredients[1]!.key;

        act(() => {
            view.result.current.setField('description', 'Mine.');
        });
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        act(() => {
            view.port.park(view.port.lastSeq(), 409, {
                kind: 'recipeConflict',
                server: sideAt(6, { ...makeRecipeVersion({ versionNumber: 6 }).snapshot, description: 'Theirs.' }),
            });
        });
        await settle();

        await expect(view.result.current.lineCommand.run(key, vi.fn())).resolves.toEqual({ kind: 'conflict' });
    });

    it('a checkpoint while a command holds the lane runs once the command answers', async () => {
        const view = mount({ recipe: twoLines(3) });
        const key = view.result.current.values.ingredients[1]!.key;
        let answer: (detail: RecipeDetail) => void = () => undefined;
        const send = vi.fn(
            () =>
                new Promise<RecipeDetail>((resolve) => {
                    answer = resolve;
                }),
        );

        act(() => {
            void view.result.current.lineCommand.run(key, send);
        });
        await settle();
        act(() => {
            view.result.current.setField('description', 'During.');
        });
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        expect(view.port.submitExclusive).not.toHaveBeenCalled();

        const answered = twoLines(4);
        await act(async () => {
            answer(answered);
            await Promise.resolve();
        });
        await settle();
        await settle();

        expect(view.port.submitted.at(-1)).toMatchObject({
            intentKind: 'update',
            payload: { input: { description: 'During.', expectedVersion: 4 } },
        });
    });
});

/**
 * code-reviewer High 1: discarding a recipe whose CREATE is parked withdrew the create and then queued a delete naming
 * the create's local ref as its dependency. That create no longer existed, so the delete waited forever and "not
 * synced" never cleared (persisted in AsyncStorage on mobile). The only server state was the withdrawn create, so
 * nothing is deleted — unless the create's outcome is unknown, when it may exist, and the editor says so before the
 * cook confirms rather than guessing.
 */
describe('discard while the create is parked', () => {
    async function parkedCreate(status?: number) {
        const view = mount();

        typeTitle(view.result);
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        const seq = view.port.lastSeq();

        act(() => {
            view.port.park(seq, status);
        });
        await settle();

        return { ...view, seq };
    }

    /**
     * REWRITTEN (GATE round 3): the withdrawal is the outbox's, decided when the Discard acts (`parkedWrite`), and a
     * transient create — which a drain re-sends by itself — is now told as one that may exist.
     */
    it('a refused create: withdrawn, no delete queued, and nothing is said about a server copy', async () => {
        const { result, port, onExit, seq, reportError } = await parkedCreate(400);

        expect(result.current.discardMayLeaveServerCopy).toBe(false);

        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(port.discarded).toEqual([{ kind: 'parkedWrite', seq }]);
        expect(port.queued()).toEqual([]);
        expect(port.submit).not.toHaveBeenCalled();
        expect(onExit).toHaveBeenCalledWith({ kind: 'discarded' });
        expect(reportError).not.toHaveBeenCalled();
    });

    it.each([
        ['outcome is unknown', undefined],
        ['refusal is transient (a drain re-sends it)', 503],
    ])('a create whose %s: the cook is told it may exist, and no delete is guessed', async (_, status) => {
        const { result, port, onExit, seq } = await parkedCreate(status);

        expect(result.current.discardMayLeaveServerCopy).toBe(true);

        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(port.discarded).toEqual([{ kind: 'parkedWrite', seq }]);
        expect(port.queued()).toEqual([]);
        expect(port.submit).not.toHaveBeenCalled();
        expect(onExit).toHaveBeenCalledWith({ kind: 'discarded' });
    });

    /**
     * REWRITTEN for the owner ruling 2026-10-17: a transient create a drain re-sends is on the wire, and Discard used to
     * leave it to the drain and finish ("as the confirm said"). It is now unavailable until the write settles.
     */
    it('⛔ a transient create a drain claims is on the wire: the outbox refuses the Discard and nothing finishes', async () => {
        const { result, port, onExit, seq, reportError, rerender } = await parkedCreate(503);

        port.claim(seq);
        rerender({ seed: {} });
        expect(result.current.writeInFlight).toBe(true);

        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        // Asked, refused, and left exactly as it was.
        expect(port.discarded).toEqual([{ kind: 'parkedWrite', seq }]);
        expect(port.stateOf(seq)).toBe('sending');
        expect(result.current.discarding).toBe(false);
        expect(onExit).not.toHaveBeenCalled();
        expect(reportError).not.toHaveBeenCalled();
    });

    it('a create parked in an earlier session (read from the outbox): withdrawn, no delete queued', async () => {
        const ref = 'local:recipe:01J0000000000000000000000A';
        const memento: DraftMemento = {
            recipeRef: ref,
            baseVersion: null,
            values: toDraftValues({ ...toRecipeFormValues(NEVER_PUBLISHED), title: 'Soup' }),
            pendingRebinds: [],
            savedAt: '2026-10-08T09:00:00.000Z',
        };
        const view = mount({ memento });
        const seq = view.port.parkEarlier(
            { entity: 'recipe', intentKind: 'create', localId: ref, produces: ref, dependsOn: [], payload: {} },
            503,
        );
        view.rerender({ seed: { memento } });

        expect(view.result.current.parked).toEqual({ failure: 'transient', kind: 'create' });

        act(() => {
            view.result.current.discard();
        });
        await settle();
        await settle();

        expect(view.port.discarded).toEqual([{ kind: 'parkedWrite', seq }]);
        expect(view.port.queued()).toEqual([]);
        expect(view.port.submit).not.toHaveBeenCalled();
    });

    it('a stored draft whose UPDATE is parked: withdrawn, and the recipe is still deleted by its id', async () => {
        const { result, port } = mount({ recipe: NEVER_PUBLISHED });

        expect(result.current.discardMayLeaveServerCopy).toBe(false);
        act(() => {
            result.current.setField('description', 'Mine.');
        });
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();
        const seq = port.lastSeq();
        act(() => {
            port.park(seq);
        });
        await settle();

        expect(result.current.discardMayLeaveServerCopy).toBe(false);
        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        // The withdrawal and the delete are ONE change now: the editor asks for the Discard and the outbox settles it.
        const remove = {
            entity: 'recipe',
            intentKind: 'delete',
            localId: 'rec_1',
            dependsOn: [],
            payload: { id: 'rec_1' },
        };

        expect(port.discarded).toEqual([{ kind: 'entity', intent: remove }]);
        expect(port.withdrawn).toEqual([]);
        expect(port.queued()).toEqual([remove]);
    });
});

/**
 * ⛔ A PUBLISHED RECIPE'S PARKED SAVE CHANGES DOES NOT OUTLIVE THE DISCARD (plan 2026-10-13-004, item 5). Discard used to
 * drop the device draft and leave the parked update in the outbox, so "Syncing 1" stayed up for ever. The cook's
 * confirmed Discard is the consent to withdraw it; the editor then hands off to the recipe, which reads the server's
 * copy, so the cook sees which outcome happened.
 */
describe('discard of a published recipe whose earlier save is parked', () => {
    async function parkedSave(status?: number) {
        const view = mount({ recipe: PUBLISHED });

        act(() => {
            view.result.current.setField('description', 'Mine.');
        });
        act(() => {
            view.result.current.saveChanges('');
        });
        await settle();
        const seq = view.port.lastSeq();

        act(() => {
            view.port.park(seq, status);
        });
        await settle();

        return { ...view, seq };
    }

    /**
     * REWRITTEN (GATE round 3): the withdrawal is decided by the outbox, inside the Discard's one mutation
     * (`SyncQueue.discard` with `parkedWrite`), from the log as it is then — never by a withdraw of the number the
     * editor last rendered. The draft goes only once the outbox has taken the change.
     */
    it('is offered, withdraws the parked update, drops the device draft and returns to the recipe', async () => {
        const { result, port, drafts, onExit, seq, reportError } = await parkedSave();

        expect(result.current.hasUnsavedChanges).toBe(true);
        expect(result.current.discardSavedChangesMayStand).toBe(true);

        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(port.discarded).toEqual([{ kind: 'parkedWrite', seq }]);
        expect(port.withdraw).not.toHaveBeenCalled();
        expect(port.queued()).toEqual([]);
        expect(port.failures).toEqual([]);
        expect(drafts.discard).toHaveBeenCalledWith('rec_1');
        expect(onExit).toHaveBeenCalledWith({ kind: 'leftForRecipe', recipeId: 'rec_1' });
        expect(reportError).not.toHaveBeenCalled();
    });

    it('a refused save is withdrawn too, and the confirm does not claim it may stand', async () => {
        const { result, port, seq } = await parkedSave(400);

        expect(result.current.discardSavedChangesMayStand).toBe(false);

        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(port.discarded).toEqual([{ kind: 'parkedWrite', seq }]);
        expect(port.stateOf(seq)).toBeUndefined();
    });

    /**
     * ⛔ THE RACE (GATE round 3 escalation). A save parked as `401` resumes when the cook signs in again, so a drain can
     * claim it after the editor last rendered it as parked. The editor then withdrew by number, the withdrawal threw on a
     * record on the wire, the throw was swallowed, and the save landed while the confirm said the recipe stays as it was.
     * Now the confirm says the changes may stand, and the outbox leaves the claimed record to the drain without throwing.
     */
    /**
     * REWRITTEN for the owner ruling 2026-10-17: a save a drain claimed used to be "left alone" while the Discard
     * finished and handed off ("the confirm said it may stand"). The claimed save is on the wire, so Discard is
     * unavailable and nothing finishes; the outbox's own refusal of a Discard that raced the claim has its own case below.
     */
    it('⛔ a 401-parked save a drain claims is on the wire: the outbox refuses the Discard and the save is left alone', async () => {
        const { result, port, onExit, drafts, seq, reportError, rerender } = await parkedSave(401);

        expect(result.current.discardSavedChangesMayStand).toBe(true);

        // The drain claims it; the editor's projection still lists it as parked.
        port.claim(seq);
        expect(port.failures.map((failure) => failure.seq)).toEqual([seq]);
        rerender({ seed: {} });
        expect(result.current.writeInFlight).toBe(true);

        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(port.discarded).toEqual([{ kind: 'parkedWrite', seq }]);
        expect(port.withdraw).not.toHaveBeenCalled();
        expect(port.stateOf(seq)).toBe('sending');
        expect(drafts.discard).not.toHaveBeenCalled();
        expect(onExit).not.toHaveBeenCalled();
        expect(reportError).not.toHaveBeenCalled();
    });

    it('⛔ the outbox refuses a Discard that raced the claim, and the save then lands: an ordinary hand-off, nothing deleted', async () => {
        const { result, port, onExit, seq } = await parkedSave(401);

        port.discard.mockImplementationOnce(async () => {
            port.claim(seq);

            return { kind: 'refused' as const, reason: 'writeInFlight' as const };
        });
        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();
        expect(result.current.discarding).toBe(false);
        expect(onExit).not.toHaveBeenCalled();

        act(() => {
            port.sync(seq, { ...PUBLISHED, currentVersion: 4 });
        });
        await settle();
        await settle();

        expect(port.queued()).toEqual([]);
        expect(onExit).toHaveBeenCalledTimes(1);
        expect(onExit).toHaveBeenCalledWith(expect.objectContaining({ kind: 'changesSaved' }));
    });

    it.each([
        ['a transient refusal', 503],
        ['a signed-out cook (nothing was sent)', 401],
    ])(
        '⛔ a save parked on %s may be resent at any moment, so the confirm says it may stand',
        async (_label, status) => {
            const { result } = await parkedSave(status);

            expect(result.current.discardSavedChangesMayStand).toBe(true);
        },
    );

    /**
     * ⛔ A PROMISE THE OUTBOX COULD NOT KEEP IS REPORTED. A conflict waits for the cook, so the confirm promised the
     * recipe stays as it was; if the outbox nonetheless finds the write on its way when the Discard acts, the cook has
     * already been told otherwise, and the gap reaches the error reporter instead of vanishing.
     */
    it('⛔ the outbox finds a write the confirm promised would not stand: the discard finishes and the gap is reported', async () => {
        const { result, port, onExit, reportError } = await parkedSave(409);

        expect(result.current.discardSavedChangesMayStand).toBe(false);
        // The record is gone by the time the outbox acts (it settled meanwhile and may have landed): `mayStand`.
        port.discard.mockResolvedValueOnce({ kind: 'mayStand' });

        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(onExit).toHaveBeenCalledWith({ kind: 'leftForRecipe', recipeId: 'rec_1' });
        expect(reportError).toHaveBeenCalledTimes(1);
        expect(isDiscardPromiseBrokenError(reportError.mock.calls[0]?.[0])).toBe(true);
    });

    /**
     * ⛔ MINOR 2 (GATE round 3): a Discard the outbox's storage refuses used to drop the draft and hand off anyway, with
     * the refusal swallowed: the parked save stayed, the device changes were gone, and nothing reported it.
     */
    it('⛔ storage refuses the change: the draft stays, the editor stays, the refusal is reported and shown', async () => {
        const { result, port, drafts, onExit, reportError } = await parkedSave(409);
        const refusal = new Error('quota exceeded');

        port.discard.mockRejectedValueOnce(refusal);
        act(() => {
            result.current.discard();
        });
        await settle();
        await settle();

        expect(drafts.discard).not.toHaveBeenCalled();
        expect(onExit).not.toHaveBeenCalled();
        expect(reportError).toHaveBeenCalledWith(refusal, { operation: 'recipeDiscard' });
        expect(result.current.discarding).toBe(false);
        expect(result.current.discardFailed).toBe(true);
        expect(port.failures).toHaveLength(1);
    });

    it('after a refused Discard, trying again finishes it, and Keep editing clears the failure instead', async () => {
        const first = await parkedSave(409);

        first.port.discard.mockRejectedValueOnce(new Error('quota exceeded'));
        act(() => {
            first.result.current.discard();
        });
        await settle();
        await settle();
        act(() => {
            first.result.current.discard();
        });
        await settle();
        await settle();

        expect(first.result.current.discardFailed).toBe(false);
        expect(first.onExit).toHaveBeenCalledWith({ kind: 'leftForRecipe', recipeId: 'rec_1' });

        const second = await parkedSave(409);

        second.port.discard.mockRejectedValueOnce(new Error('quota exceeded'));
        act(() => {
            second.result.current.discard();
        });
        await settle();
        await settle();
        act(() => {
            second.result.current.cancelDiscard();
        });

        expect(second.result.current.discardFailed).toBe(false);
        expect(second.onExit).not.toHaveBeenCalled();
    });
});

describe('held re-picks: what the server already holds (code-reviewer Medium 5, staff-architect)', () => {
    beforeEach(() => {
        vi.useRealTimers();
    });

    const IDS = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'] as const;
    const REBOUND = '00000000-0000-4000-8000-00000000000f';
    const NEWER = '00000000-0000-4000-8000-00000000000e';
    const TARGET = { kind: 'catalogFood', foodId: '00000000-0000-4000-8000-0000000000aa' } as const;
    const NEWER_TARGET = { kind: 'catalogFood', foodId: '00000000-0000-4000-8000-0000000000bb' } as const;
    const published = (version: number, second: string = IDS[1]): RecipeDetail =>
        makeRecipeDetail({
            id: 'rec_1',
            currentVersion: version,
            status: RecipeStatus.PUBLISHED,
            ingredients: [
                makeIngredientView({ ingredientId: IDS[0], name: 'Olive oil' }),
                makeIngredientView({ ingredientId: second, name: 'chick' }),
            ],
        });

    it('a rebind answer does not overwrite a newer pick of the same line held meanwhile, and the newer one is sent next', async () => {
        const view = mount({ recipe: published(3) });
        const key = view.result.current.values.ingredients[1]!.key;
        let answerFirst: (detail: RecipeDetail) => void = () => undefined;
        view.rebindLine
            .mockImplementationOnce(
                () =>
                    new Promise<RecipeDetail>((resolve) => {
                        answerFirst = resolve;
                    }),
            )
            .mockImplementationOnce(async () => published(5, NEWER));

        act(() => {
            view.result.current.lineCommand.hold(
                { lineKey: key, target: TARGET },
                { ingredientId: REBOUND, name: 'Chickpeas', isUserEntered: false },
            );
        });
        act(() => {
            view.result.current.saveChanges('');
        });
        await settle();
        expect(view.rebindLine).toHaveBeenCalledTimes(1);

        act(() => {
            view.result.current.lineCommand.hold(
                { lineKey: key, target: NEWER_TARGET },
                { ingredientId: NEWER, name: 'Garbanzo', isUserEntered: false },
            );
        });
        await act(async () => {
            answerFirst(published(4, REBOUND));
            await Promise.resolve();
        });
        await settle();
        await settle();

        expect(view.rebindLine).toHaveBeenCalledTimes(2);
        expect(view.rebindLine).toHaveBeenLastCalledWith(
            { recipeId: 'rec_1', position: 1, expectedVersion: 4 },
            NEWER_TARGET,
        );
        expect(view.result.current.values.ingredients[1]).toMatchObject({ key, ingredientId: NEWER });
    });

    it('a reload after a rebind that landed but was never recorded sends no second rebind, and saves', async () => {
        // The device draft was built on version 3 and still holds the re-pick; the server is at version 4 because the
        // rebind landed before the editor could record it.
        const base = published(3);
        const values = toRecipeFormValues(base);
        const key = values.ingredients[1]!.key;
        const memento: DraftMemento = {
            recipeRef: 'rec_1',
            baseVersion: 3,
            values: toDraftValues({
                ...values,
                description: 'Smokier.',
                ingredients: values.ingredients.map((line) =>
                    line.key === key
                        ? { ...line, ingredientId: REBOUND, name: 'Chickpeas', isUserEntered: false }
                        : line,
                ),
            }),
            pendingRebinds: [{ lineKey: key, target: TARGET }],
            savedAt: '2026-10-09T11:00:00.000Z',
        };
        const view = mount({ recipe: published(4, REBOUND), memento });

        act(() => {
            view.result.current.saveChanges('');
        });
        await settle();
        await settle();

        expect(view.rebindLine).not.toHaveBeenCalled();
        expect(view.port.submitted).toHaveLength(1);
        expect(view.port.submitted[0]).toMatchObject({
            intentKind: 'update',
            payload: { input: { description: 'Smokier.', expectedVersion: 3 } },
        });
    });

    it('a reload whose only change was that landed rebind reads as saved, with no resume notice', () => {
        const base = published(3);
        const values = toRecipeFormValues(base);
        const key = values.ingredients[1]!.key;
        const memento: DraftMemento = {
            recipeRef: 'rec_1',
            baseVersion: 3,
            values: toDraftValues({
                ...values,
                ingredients: values.ingredients.map((line) =>
                    line.key === key ? { ...line, ingredientId: REBOUND, name: 'chick', isUserEntered: false } : line,
                ),
            }),
            pendingRebinds: [{ lineKey: key, target: TARGET }],
            savedAt: '2026-10-09T11:00:00.000Z',
        };
        const view = mount({ recipe: published(4, REBOUND), memento });

        expect(view.result.current.hasUnsavedChanges).toBe(false);
        expect(view.result.current.resume).toBeUndefined();
    });
});

describe('held re-picks on a line the server no longer stores', () => {
    beforeEach(() => {
        vi.useRealTimers();
    });

    it('a reload whose held re-pick names a line another device removed sends no rebind and one update, once', async () => {
        const IDS3 = [
            '00000000-0000-4000-8000-000000000001',
            '00000000-0000-4000-8000-000000000002',
            '00000000-0000-4000-8000-000000000003',
        ] as const;
        const REBOUND = '00000000-0000-4000-8000-00000000000f';
        const threeLines = makeRecipeDetail({
            id: 'rec_1',
            currentVersion: 3,
            status: RecipeStatus.PUBLISHED,
            ingredients: IDS3.map((ingredientId) => makeIngredientView({ ingredientId })),
        });
        // Another device removed the third line: the server is at version 4 with two.
        const twoLines = {
            ...threeLines,
            currentVersion: 4,
            ingredients: threeLines.ingredients.slice(0, 2),
        };
        const values = toRecipeFormValues(threeLines);
        const key = values.ingredients[2]!.key;
        const memento: DraftMemento = {
            recipeRef: 'rec_1',
            baseVersion: 3,
            values: toDraftValues({
                ...values,
                ingredients: values.ingredients.map((line) =>
                    line.key === key ? { ...line, ingredientId: REBOUND, isUserEntered: false } : line,
                ),
            }),
            pendingRebinds: [{ lineKey: key, target: { kind: 'name', name: 'chickpeas' } }],
            savedAt: '2026-10-09T11:00:00.000Z',
        };
        const view = mount({ recipe: twoLines, memento });

        act(() => {
            view.result.current.saveChanges('');
        });
        await settle();
        await settle();
        await settle();

        expect(view.rebindLine).not.toHaveBeenCalled();
        expect(view.port.submitted).toHaveLength(1);
        expect(view.port.submitted[0]).toMatchObject({
            intentKind: 'update',
            payload: { input: { expectedVersion: 3 } },
        });
        expect(vi.mocked(view.drafts.save).mock.calls.length).toBeLessThanOrEqual(1);
    });
});

/**
 * ADDED for the owner ruling of 2026-10-26 (ADR-0073 section 12): a draft holds no slot. With every slot used, a private
 * draft is SAVED as the cook chose, and PUBLISHING it is what is refused - before anything is sent, so the recipe is never
 * published public behind the cook's back and no write is parked on a refusal that cannot succeed.
 */
describe('a private draft with every slot used (ADR-0073 section 12)', () => {
    const privateComplete = () => ({ ...complete(), visibility: RecipeVisibility.PRIVATE });
    const publicComplete = () => ({ ...complete(), visibility: RecipeVisibility.PUBLIC });

    it('⛔ a draft save sends Private as chosen: no slot is taken', async () => {
        const { result, port } = mount({}, undefined, fakePort(), 'slots');

        act(() => {
            result.current.setValues(privateComplete());
        });
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();

        expect(port.submitted[0]).toMatchObject({
            intentKind: 'create',
            payload: { input: { status: 'draft', visibility: RecipeVisibility.PRIVATE } },
        });
        expect(result.current.publishBlocked).toBeUndefined();
    });

    it('⛔ Publish is refused with slotsFull, sends nothing, and opens the noSlot dialog', async () => {
        const { result, port } = mount({}, undefined, fakePort(), 'slots');

        act(() => {
            result.current.setValues(privateComplete());
        });
        let outcome: unknown;
        act(() => {
            outcome = result.current.publish('');
        });
        await settle();

        expect(outcome).toEqual({ kind: 'slotsFull' });
        expect(result.current.publishBlocked).toEqual({ kind: 'noSlot' });
        expect(port.submitExclusive).not.toHaveBeenCalled();
        expect(result.current.state.status).toBe('editing');
    });

    it('⛔ Publish opens the noSlot dialog and sends nothing; Keep as draft keeps the draft and the Private choice', async () => {
        const { result, port } = mount({}, undefined, fakePort(), 'slots');

        act(() => {
            result.current.setValues(privateComplete());
        });
        act(() => {
            result.current.publish('');
        });
        await settle();

        expect(result.current.publishBlocked).toEqual({ kind: 'noSlot' });
        expect(port.submitExclusive).not.toHaveBeenCalled();

        act(() => {
            result.current.keepAsDraft();
        });
        await settle();

        expect(result.current.publishBlocked).toBeUndefined();
        expect(result.current.values.visibility).toBe(RecipeVisibility.PRIVATE);
        expect(port.submitExclusive).not.toHaveBeenCalled();
    });

    it('"Publish as public" on the noSlot dialog moves the choice to Public and publishes it public', async () => {
        const { result, port } = mount({}, undefined, fakePort(), 'slots');

        act(() => {
            result.current.setValues(privateComplete());
        });
        act(() => {
            result.current.publish('');
        });
        act(() => {
            result.current.publishAsPublic();
        });
        await settle();

        expect(result.current.publishBlocked).toBeUndefined();
        expect(result.current.values.visibility).toBe(RecipeVisibility.PUBLIC);
        expect(port.submitted[0]).toMatchObject({ payload: { input: { status: 'published', visibility: 'public' } } });
    });

    it('⛔ a draft save never opens the dialog: only a Publish asks', async () => {
        const { result } = mount({}, undefined, fakePort(), 'slots');

        act(() => {
            result.current.setValues(privateComplete());
        });
        act(() => {
            result.current.checkpoint('sectionChange');
        });
        await settle();

        expect(result.current.publishBlocked).toBeUndefined();
    });

    it('after Keep as draft, making the draft Public lets the Publish go out', async () => {
        const { result, port } = mount({}, undefined, fakePort(), 'slots');

        act(() => {
            result.current.setValues(privateComplete());
        });
        act(() => {
            result.current.publish('');
        });
        expect(result.current.publishBlocked).toEqual({ kind: 'noSlot' });

        act(() => {
            result.current.keepAsDraft();
        });
        act(() => {
            result.current.setValues(publicComplete());
        });
        act(() => {
            result.current.publish('');
        });
        await settle();

        expect(result.current.publishBlocked).toBeUndefined();

        expect(port.submitted[0]).toMatchObject({ payload: { input: { status: 'published', visibility: 'public' } } });
    });

    it('a PUBLIC draft publishes with every slot used (it takes no slot)', async () => {
        const { result, port } = mount({}, undefined, fakePort(), 'slots');

        act(() => {
            result.current.setValues(publicComplete());
        });
        let outcome: unknown;
        act(() => {
            outcome = result.current.publish('');
        });
        await settle();

        expect(outcome).toEqual({ kind: 'send' });
        expect(port.submitExclusive).toHaveBeenCalledOnce();
    });

    it('with no refusal known, a private draft publishes (the server decides under its lock)', async () => {
        const { result, port } = mount({}, undefined, fakePort(), undefined);

        act(() => {
            result.current.setValues(privateComplete());
        });
        act(() => {
            result.current.publish('');
        });
        await settle();

        expect(port.submitExclusive).toHaveBeenCalledOnce();
    });

    it('a recipe that is ALREADY published and private holds its slot: Save changes is not refused', async () => {
        const published = makeRecipeDetail({
            id: 'rec_1',
            currentVersion: 3,
            status: RecipeStatus.PUBLISHED,
            visibility: RecipeVisibility.PRIVATE,
        });
        const { result, port } = mount({ recipe: published }, undefined, fakePort(), 'slots');

        act(() => {
            result.current.setField('description', 'Creamier.');
        });
        let outcome: unknown;
        act(() => {
            outcome = result.current.saveChanges('');
        });
        await settle();

        expect(outcome).toEqual({ kind: 'send' });
        expect(port.submitExclusive).toHaveBeenCalledOnce();
    });
});

/**
 * ADDED after review. When the slot read had failed (or was stale) at the press, the client sends the Publish by design - the
 * count is a display fact - and the server answers the UPDATE with `PRIVATE_SLOTS_FULL`, an answer an update could not give
 * before. The write parks behind Try again. Try again must not re-send what the cook's own standing now says cannot succeed:
 * that would be the old stuck save, moved from the create to the publish.
 */
describe('Try again after a Publish the server refused for want of a slot', () => {
    it('⛔ re-asks the gate with the standing as it is NOW: nothing is re-sent, the refusal is drawn, the parked write is withdrawn', async () => {
        const standing: { refusal: PrivateRefusal | undefined } = { refusal: undefined };
        const { result, port, rerender } = mount({}, undefined, fakePort(), () => standing.refusal);

        act(() => {
            result.current.setValues({ ...complete(), visibility: RecipeVisibility.PRIVATE });
        });
        act(() => {
            result.current.publish('');
        });
        await settle();
        const seq = port.lastSeq();
        expect(port.submitted).toHaveLength(1);
        // The server refused it (the standing was unknown at the press), so it parks.
        act(() => {
            port.park(seq);
        });
        await settle();
        expect(result.current.parked).toMatchObject({ kind: 'create' });

        // The slot read now answers: every slot is used.
        standing.refusal = 'slots';
        rerender({ seed: {} });
        act(() => {
            result.current.retry();
        });
        await settle();
        await settle();

        expect(port.submitted).toHaveLength(1);
        expect(port.withdrawn).toEqual([seq]);
        expect(result.current.publishBlocked).toEqual({ kind: 'noSlot' });
        expect(result.current.publishBlocked).toEqual({ kind: 'noSlot' });
        expect(result.current.parked).toBeUndefined();
    });

    it('with the standing still unknown, Try again re-sends (the server decides)', async () => {
        const { result, port } = mount({}, undefined, fakePort(), undefined);

        act(() => {
            result.current.setValues({ ...complete(), visibility: RecipeVisibility.PRIVATE });
        });
        act(() => {
            result.current.publish('');
        });
        await settle();
        act(() => {
            port.park(port.lastSeq());
        });
        await settle();

        act(() => {
            result.current.retry();
        });
        await settle();
        await settle();

        expect(port.submitted).toHaveLength(2);
    });
});

/**
 * ADDED for the owner rule "nothing may turn a private recipe public on its own". A never-published draft the server holds
 * as Public, which the cook then marked Private, must have its visibility written BEFORE the publish update: the server
 * skips the slot check for a recipe it holds as public, so the old order (publish, then visibility) published it public
 * first. A draft takes no slot, so the write succeeds; the publish then meets the server's under-lock slot check with the
 * recipe already private. The visibility write does not bump the version, so the publish still names the cook's version.
 */
describe('the visibility write comes BEFORE the first publish of a stored draft', () => {
    const STORED_PUBLIC = makeRecipeDetail({
        id: 'rec_1',
        currentVersion: 3,
        status: RecipeStatus.DRAFT,
        visibility: RecipeVisibility.PUBLIC,
    });
    const STORED_PRIVATE = { ...STORED_PUBLIC, visibility: RecipeVisibility.PRIVATE };

    function chooseVisibility(
        view: { readonly result: { readonly current: UseRecipeEditorResult } },
        visibility: RecipeVisibility,
    ) {
        act(() => {
            view.result.current.setField('visibility', visibility);
        });
    }

    it('⛔ sends the visibility first, then the publish update, at the same version', async () => {
        const view = mount({ recipe: STORED_PUBLIC });
        view.setVisibility.mockResolvedValue(STORED_PRIVATE);
        chooseVisibility(view, RecipeVisibility.PRIVATE);

        act(() => {
            view.result.current.publish('');
        });
        await settle();
        await settle();

        expect(view.setVisibility).toHaveBeenCalledExactlyOnceWith('rec_1', RecipeVisibility.PRIVATE);
        expect(view.port.submitted).toHaveLength(1);
        expect(view.port.submitted[0]).toMatchObject({
            intentKind: 'update',
            payload: { input: { status: 'published', expectedVersion: 3 } },
        });
        expect(view.setVisibility.mock.invocationCallOrder[0]).toBeLessThan(
            view.port.submitExclusive.mock.invocationCallOrder[0] ?? 0,
        );
    });

    it('⛔ a visibility write the server refuses sends no publish, and Retry runs the step again', async () => {
        const view = mount({ recipe: STORED_PUBLIC });
        view.setVisibility.mockRejectedValueOnce(new Error('network'));
        chooseVisibility(view, RecipeVisibility.PRIVATE);

        act(() => {
            view.result.current.publish('');
        });
        await settle();
        await settle();

        expect(view.port.submitExclusive).not.toHaveBeenCalled();
        expect(view.reportError).toHaveBeenCalledOnce();
        expect(view.result.current.parked).toEqual({ failure: 'transient', kind: 'update' });
        expect(view.onExit).not.toHaveBeenCalled();

        view.setVisibility.mockResolvedValue(STORED_PRIVATE);
        act(() => {
            view.result.current.retry();
        });
        await settle();
        await settle();

        expect(view.setVisibility).toHaveBeenCalledTimes(2);
        expect(view.port.submitted[0]).toMatchObject({ payload: { input: { status: 'published' } } });
        expect(view.result.current.parked).toBeUndefined();
    });

    it('sends no visibility write when the server already holds the cook’s choice', async () => {
        const view = mount({ recipe: STORED_PUBLIC });

        act(() => {
            view.result.current.publish('');
        });
        await settle();

        expect(view.setVisibility).not.toHaveBeenCalled();
        expect(view.port.submitted[0]).toMatchObject({ payload: { input: { status: 'published' } } });
    });

    it('⛔ a Publish pressed while a draft save is on the wire waits for it, then writes the visibility first', async () => {
        const view = mount({ recipe: STORED_PUBLIC });
        // The server answers with the recipe as it is then: the draft save made version 4.
        view.setVisibility.mockResolvedValue({ ...STORED_PRIVATE, currentVersion: 4 });
        chooseVisibility(view, RecipeVisibility.PRIVATE);
        act(() => {
            view.result.current.setField('description', 'Edited.');
        });
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        const draftSeq = view.port.lastSeq();
        view.port.claim(draftSeq);

        act(() => {
            view.result.current.publish('');
        });
        await settle();

        expect(view.setVisibility).not.toHaveBeenCalled();
        expect(view.port.submitted).toHaveLength(1);

        act(() => {
            view.port.sync(draftSeq, { ...STORED_PUBLIC, currentVersion: 4, description: 'Edited.' });
        });
        await settle();
        await settle();

        expect(view.setVisibility).toHaveBeenCalledExactlyOnceWith('rec_1', RecipeVisibility.PRIVATE);
        expect(view.port.submitted[1]).toMatchObject({
            payload: { input: { status: 'published', expectedVersion: 4 } },
        });
    });

    /** Architect review of 32d953b2d: the write makes no version, so an answer at another version is another editor's work. */
    it('⛔ an answer at a newer version is not adopted: no publish over the other editor’s change, Try again offered', async () => {
        const view = mount({ recipe: STORED_PUBLIC });
        view.setVisibility.mockResolvedValue({ ...STORED_PRIVATE, currentVersion: 9 });
        chooseVisibility(view, RecipeVisibility.PRIVATE);

        act(() => {
            view.result.current.publish('');
        });
        await settle();
        await settle();

        expect(view.port.submitExclusive).not.toHaveBeenCalled();
        expect(view.result.current.parked).toEqual({ failure: 'transient', kind: 'update' });
    });

    it('⛔ an answer that does not hold the visibility sent stops, instead of sending it again without end', async () => {
        const view = mount({ recipe: STORED_PUBLIC });
        view.setVisibility.mockResolvedValue(STORED_PUBLIC);
        chooseVisibility(view, RecipeVisibility.PRIVATE);

        act(() => {
            view.result.current.publish('');
        });
        await settle();
        await settle();

        expect(view.setVisibility).toHaveBeenCalledOnce();
        expect(view.port.submitExclusive).not.toHaveBeenCalled();
        expect(view.result.current.parked).toEqual({ failure: 'transient', kind: 'update' });
    });

    it('a second Publish press while the visibility write is out is busy: one write, one publish', async () => {
        const view = mount({ recipe: STORED_PUBLIC });
        let answer: (detail: RecipeDetail) => void = () => undefined;
        view.setVisibility.mockImplementation(
            () =>
                new Promise<RecipeDetail>((resolve) => {
                    answer = resolve;
                }),
        );
        chooseVisibility(view, RecipeVisibility.PRIVATE);

        act(() => {
            view.result.current.publish('');
        });
        let second: unknown;
        act(() => {
            second = view.result.current.publish('');
        });

        expect(second).toEqual({ kind: 'busy' });

        answer(STORED_PRIVATE);
        await settle();
        await settle();

        expect(view.setVisibility).toHaveBeenCalledOnce();
        expect(view.port.submitted).toHaveLength(1);
    });
});

/**
 * Owner ruling 2026-10-26 (the blocked-publish dialog, which replaced the stop-and-ask): the last case of "nothing turns a
 * private recipe public on its own". A Private the server is KNOWN to refuse no longer publishes public on Publish.
 * REWRITTEN for ADR-0077 section 6: the `webImport` ask (Pro plus a change of the cook's own) is gone, so these cases
 * run on the slots refusal, the only one left. REWRITES "a Private the server is known to refuse for want of Pro is not
 * sent: the recipe publishes public", which asserted the behaviour this ruling removes.
 */
describe('Publish of a Private the server is known to refuse (slots full; an imported public-web recipe is no exception, ADR-0077 section 6)', () => {
    const STORED_PUBLIC = makeRecipeDetail({
        id: 'rec_1',
        currentVersion: 3,
        status: RecipeStatus.DRAFT,
        visibility: RecipeVisibility.PUBLIC,
    });

    function mountPrivate(refusal: PrivateRefusal | undefined) {
        const view = mount({ recipe: STORED_PUBLIC }, undefined, fakePort(), refusal);

        act(() => {
            view.result.current.setField('visibility', RecipeVisibility.PRIVATE);
        });

        return view;
    }

    function press(view: { readonly result: { readonly current: UseRecipeEditorResult } }) {
        act(() => {
            view.result.current.publish('');
        });
    }

    it('⛔ a slots refusal opens the ask and sends nothing', async () => {
        const view = mountPrivate('slots');

        press(view);
        await settle();

        expect(view.result.current.publishBlocked).toEqual({ kind: 'noSlot' });
        expect(view.setVisibility).not.toHaveBeenCalled();
        expect(view.port.submitExclusive).not.toHaveBeenCalled();
        expect(view.result.current.values.visibility).toBe(RecipeVisibility.PRIVATE);
    });

    it('"Publish as public" publishes with visibility public, and the editor’s choice moves to Public', async () => {
        const view = mountPrivate('slots');
        press(view);

        act(() => {
            view.result.current.publishAsPublic();
        });
        await settle();

        expect(view.result.current.publishBlocked).toBeUndefined();
        expect(view.result.current.values.visibility).toBe(RecipeVisibility.PUBLIC);
        expect(view.setVisibility).not.toHaveBeenCalled();
        expect(view.port.submitted).toHaveLength(1);
        expect(view.port.submitted[0]).toMatchObject({ payload: { input: { status: 'published' } } });
    });

    it('⛔ "Keep as draft" sends nothing and keeps the cook’s Private', async () => {
        const view = mountPrivate('slots');
        press(view);

        act(() => {
            view.result.current.keepAsDraft();
        });
        await settle();

        expect(view.result.current.publishBlocked).toBeUndefined();
        expect(view.result.current.values.visibility).toBe(RecipeVisibility.PRIVATE);
        expect(view.setVisibility).not.toHaveBeenCalled();
        expect(view.port.submitExclusive).not.toHaveBeenCalled();
    });

    it('⛔ a cook who moved the choice to Public themselves publishes with no ask', async () => {
        const view = mountPrivate('slots');
        act(() => {
            view.result.current.setField('visibility', RecipeVisibility.PUBLIC);
        });

        press(view);
        await settle();

        expect(view.result.current.publishBlocked).toBeUndefined();
        expect(view.port.submitted[0]).toMatchObject({ payload: { input: { status: 'published' } } });
    });

    it('asks again on the next Publish after Keep as draft', async () => {
        const view = mountPrivate('slots');
        press(view);
        act(() => {
            view.result.current.keepAsDraft();
        });

        press(view);

        expect(view.result.current.publishBlocked).toEqual({ kind: 'noSlot' });
        expect(view.port.submitExclusive).not.toHaveBeenCalled();
    });

    it('⛔ a cook who CAN keep it private is never asked: the visibility goes first', async () => {
        const view = mountPrivate(undefined);
        view.setVisibility.mockResolvedValue({ ...STORED_PUBLIC, visibility: RecipeVisibility.PRIVATE });

        press(view);
        await settle();
        await settle();

        expect(view.result.current.publishBlocked).toBeUndefined();
        expect(view.setVisibility).toHaveBeenCalledExactlyOnceWith('rec_1', RecipeVisibility.PRIVATE);
    });

    it('is not asked when the cook chose Public', async () => {
        const view = mount({ recipe: STORED_PUBLIC }, undefined, fakePort(), 'slots');

        press(view);
        await settle();

        expect(view.result.current.publishBlocked).toBeUndefined();
        expect(view.port.submitted).toHaveLength(1);
    });

    it('only a Publish asks: a draft checkpoint sends no ask and no visibility', async () => {
        const view = mountPrivate('slots');

        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();

        expect(view.result.current.publishBlocked).toBeUndefined();
        expect(view.setVisibility).not.toHaveBeenCalled();
    });
});

/**
 * Owner ruling 2026-10-26, code owed: a server `PRIVATE_SLOTS_FULL` on the FIRST publish attempt - the client did not know
 * the slots were full, e.g. another device used the last slot - opens the same "Your private slots are full" dialog, with
 * the server's limit as the total, instead of parking behind Try again.
 */
describe('a Publish the server refuses for want of a private slot the client did not know was gone', () => {
    const STORED_DRAFT = makeRecipeDetail({
        id: 'rec_1',
        currentVersion: 3,
        status: RecipeStatus.DRAFT,
        visibility: RecipeVisibility.PRIVATE,
    });
    const FULL = { kind: 'recipeSlotsFull', used: 50, limit: 50 } as const;

    async function publishRefusedByServer() {
        const view = mount({ recipe: STORED_DRAFT }, undefined, fakePort(), undefined);
        act(() => {
            view.result.current.publish('');
        });
        await settle();
        const seq = view.port.lastSeq();
        act(() => {
            view.port.park(seq, 403, FULL);
        });
        await settle();
        await settle();

        return { view, seq };
    }

    it('⛔ opens the noSlot dialog with the server’s limit, withdraws the parked write, and leaves no Try again', async () => {
        const { view, seq } = await publishRefusedByServer();

        expect(view.result.current.publishBlocked).toEqual({ kind: 'noSlot', total: 50 });
        expect(view.port.withdrawn).toEqual([seq]);
        expect(view.result.current.parked).toBeUndefined();
        expect(view.result.current.values.visibility).toBe(RecipeVisibility.PRIVATE);
    });

    it('Keep as draft then sends nothing more and keeps Private', async () => {
        const { view } = await publishRefusedByServer();
        const sent = view.port.submitted.length;

        act(() => {
            view.result.current.keepAsDraft();
        });
        await settle();

        expect(view.result.current.publishBlocked).toBeUndefined();
        expect(view.port.submitted).toHaveLength(sent);
        expect(view.result.current.values.visibility).toBe(RecipeVisibility.PRIVATE);
    });

    it('Publish as public then publishes it public', async () => {
        const { view } = await publishRefusedByServer();
        view.setVisibility.mockResolvedValue({ ...STORED_DRAFT, visibility: RecipeVisibility.PUBLIC });

        act(() => {
            view.result.current.publishAsPublic();
        });
        await settle();
        await settle();

        expect(view.result.current.values.visibility).toBe(RecipeVisibility.PUBLIC);
        expect(view.port.submitted.at(-1)).toMatchObject({ payload: { input: { status: 'published' } } });
    });

    it('⛔ a visibility write the server refuses with PRIVATE_SLOTS_FULL opens the same dialog, not the failure alert', async () => {
        const view = mount(
            { recipe: { ...STORED_DRAFT, visibility: RecipeVisibility.PUBLIC } },
            undefined,
            fakePort(),
            undefined,
        );
        view.setVisibility.mockRejectedValue(new PrivateSlotsFullError(50, 50));
        act(() => {
            view.result.current.setField('visibility', RecipeVisibility.PRIVATE);
        });

        act(() => {
            view.result.current.publish('');
        });
        await settle();
        await settle();

        expect(view.result.current.publishBlocked).toEqual({ kind: 'noSlot', total: 50 });
        expect(view.reportError).not.toHaveBeenCalled();
        expect(view.result.current.parked).toBeUndefined();
    });

    it('a 403 with no slots answer (anything else the server refuses) still parks behind Try again', async () => {
        const view = mount({ recipe: STORED_DRAFT }, undefined, fakePort(), undefined);
        act(() => {
            view.result.current.publish('');
        });
        await settle();
        act(() => {
            view.port.park(view.port.lastSeq(), 403);
        });
        await settle();

        expect(view.result.current.publishBlocked).toBeUndefined();
        expect(view.result.current.parked).toMatchObject({ kind: 'update' });
    });
});

/**
 * Designer ruling 2026-11-09 (designAnswers, the refusal, item 4): a refused write is never offered again with Try again.
 * The server's `400 PRIVATE_FOODS_ON_PUBLIC_RECIPE` is dropped from the outbox as it lands (a record may be withdrawn, never
 * re-sent: ADR-0057), the editor keeps the refused lines for its sheet, and the cook's next Publish sends the CURRENT draft.
 * It never reaches the general save-failure notice, whatever the order of steps.
 */
describe('a Publish the server refuses for a private food in a public recipe', () => {
    const SALT = makeIngredientView({
        ingredientId: '00000000-0000-4000-8000-000000000001',
        name: 'Salt',
        foodId: 'food_salt',
    });
    const MIX = makeIngredientView({
        ingredientId: '00000000-0000-4000-8000-000000000002',
        name: 'My spice mix',
        foodId: 'food_mix',
        foodVisibility: 'private',
    });
    const PUBLIC_DRAFT = makeRecipeDetail({
        id: 'rec_1',
        currentVersion: 3,
        status: RecipeStatus.DRAFT,
        visibility: RecipeVisibility.PUBLIC,
        cuisine: 'Italian',
        ingredients: [SALT, MIX],
    });
    const REFUSED = { kind: 'recipePrivateFoods', lines: [{ sortOrder: 1, foodId: 'food_mix' }] } as const;

    async function publishRefused() {
        const view = mount({ recipe: PUBLIC_DRAFT }, undefined, fakePort(), undefined);
        act(() => {
            view.result.current.publish('');
        });
        await settle();
        const seq = view.port.lastSeq();
        act(() => {
            view.port.park(seq, 400, REFUSED);
        });
        await settle();
        await settle();

        return { view, seq };
    }

    it('⛔ drops the refused record at once, offers no Try again, and keeps the refused lines for the sheet', async () => {
        const { view, seq } = await publishRefused();

        expect(view.port.withdrawn).toEqual([seq]);
        expect(view.result.current.parked).toBeUndefined();
        expect(view.result.current.saveStatus.kind).not.toBe('syncFailed');
        expect(view.result.current.privateFoodRefusal?.lines).toEqual(REFUSED.lines);
    });

    // The drain drops a refusal as it lands (ruling a369e1852), so the record is already out of the log: the editor shows
    // the refusal and clears its lane, and asks the outbox to withdraw nothing.
    it('⛔ a refusal the outbox already DROPPED is shown at once, with no withdrawal asked for', async () => {
        const view = mount({ recipe: PUBLIC_DRAFT }, undefined, fakePort(), undefined);
        act(() => {
            view.result.current.publish('');
        });
        await settle();
        const seq = view.port.lastSeq();
        act(() => {
            view.port.drop(seq, 400, REFUSED);
        });
        await settle();

        expect(view.port.withdraw).not.toHaveBeenCalled();
        expect(view.port.stateOf(seq)).toBeUndefined();
        expect(view.result.current.privateFoodRefusal?.lines).toEqual(REFUSED.lines);
        expect(view.result.current.parked).toBeUndefined();
        expect(view.result.current.writeInFlight).toBe(false);
        expect(view.result.current.saveStatus.kind).not.toBe('syncFailed');
    });

    it('⛔ a dropped record whose answer no refusal names still leaves the lane: the Publish does not hang', async () => {
        const view = mount({ recipe: PUBLIC_DRAFT }, undefined, fakePort(), undefined);
        act(() => {
            view.result.current.publish('');
        });
        await settle();
        const seq = view.port.lastSeq();
        act(() => {
            view.port.drop(seq, 410, { kind: 'recipeDeleted', id: PUBLIC_DRAFT.id });
        });
        await settle();

        expect(view.port.withdraw).not.toHaveBeenCalled();
        expect(view.result.current.writeInFlight).toBe(false);
        expect(view.result.current.parked).toBeUndefined();
        // Left as it was, the lane kept the gone write as its outstanding one: the Publish stayed `finishing` and the save
        // `syncing` for good.
        expect(view.result.current.state.status).toBe('editing');
        expect(view.result.current.saveStatus.kind).not.toBe('syncing');
    });

    it('⛔ the cook removes the private line: Publish sends the CURRENT draft, and nothing refused is left behind', async () => {
        const { view, seq } = await publishRefused();
        const values = view.result.current.values;

        act(() => {
            view.result.current.setValues({
                ...values,
                ingredients: values.ingredients.filter((line) => line.foodId !== 'food_mix'),
            });
        });
        act(() => {
            view.result.current.publish('');
        });
        await settle();

        const sent = view.port.submitted.at(-1) as { payload: { input: { ingredients: { ingredientId: string }[] } } };

        expect(view.port.submitted).toHaveLength(2);
        // The CURRENT draft: the salt line only, with the private line gone.
        expect(sent.payload.input.ingredients.map((line) => line.ingredientId)).toEqual([SALT.ingredientId]);
        // The refused record was dropped, once; it was never re-sent.
        expect(view.port.withdrawn).toEqual([seq]);
        expect(view.result.current.parked).toBeUndefined();
    });
});

/**
 * The device path behind the missing refusal sheet: the cook renames the private line, closes the editor (its exit
 * checkpoint saves through the outbox), opens it again and presses Publish. The second editor must show the server's
 * refusal exactly as one editor would: the lines for the sheet, the refused record dropped, nothing published.
 */
describe('a Publish refused for a private food after the editor was closed and opened again', () => {
    const SALT = makeIngredientView({
        ingredientId: '00000000-0000-4000-8000-000000000001',
        name: 'Salt',
        foodId: 'food_salt',
    });
    const MIX = makeIngredientView({
        ingredientId: '00000000-0000-4000-8000-000000000002',
        name: 'Smoked Chili Oil',
        foodId: 'food_mix',
        foodVisibility: 'private',
    });
    const PUBLIC_DRAFT = makeRecipeDetail({
        id: 'rec_1',
        currentVersion: 3,
        status: RecipeStatus.DRAFT,
        visibility: RecipeVisibility.PUBLIC,
        cuisine: 'Italian',
        ingredients: [SALT, MIX],
    });
    const RENAMED = { ...MIX, displayText: 'pie crust', note: '9 inch', preparation: 'unbaked' };
    const SAVED = makeRecipeDetail({ ...PUBLIC_DRAFT, currentVersion: 4, ingredients: [SALT, RENAMED] });
    const REFUSED = { kind: 'recipePrivateFoods', lines: [{ sortOrder: 1, foodId: 'food_mix' }] } as const;

    /** The first editor: the private line renamed in the row editor, then closed (its exit checkpoint queues the save). */
    async function closedAfterRename() {
        const first = mount({ recipe: PUBLIC_DRAFT }, undefined, fakePort(), undefined);
        act(() => {
            first.result.current.dispatch({
                kind: 'updateIngredientAt',
                index: 1,
                patch: { displayText: 'pie crust', note: '9 inch', preparation: 'unbaked' },
            });
        });
        act(() => {
            first.result.current.checkpoint('editorExit');
        });
        await settle();
        const memento = first.drafts.saved.at(-1);
        first.unmount();

        expect(first.port.submitted.at(-1)).toMatchObject({ intentKind: 'update', localId: 'rec_1' });
        expect(memento).toBeDefined();

        return { port: first.port, saveSeq: first.port.lastSeq(), memento };
    }

    async function publishRefusedInBy(
        second: ReturnType<typeof mount>,
        port: ReturnType<typeof fakePort>,
        refuse: (seq: number) => void,
    ) {
        act(() => {
            second.result.current.publish('');
        });
        await settle();
        await settle();
        const seq = port.lastSeq();
        act(() => {
            refuse(seq);
        });
        await settle();
        await settle();

        return seq;
    }

    const publishRefusedIn = async (second: ReturnType<typeof mount>, port: ReturnType<typeof fakePort>) =>
        publishRefusedInBy(second, port, (seq) => port.park(seq, 400, REFUSED));

    /**
     * The refusal is shown and the refused record is gone. A PARKED one is gone because the editor withdrew it; a DROPPED
     * one left the log as it settled, so the editor must ask for no withdrawal of it.
     */
    function expectRefusalShown(
        second: ReturnType<typeof mount>,
        port: ReturnType<typeof fakePort>,
        seq: number,
        via: 'parked' | 'dropped' = 'parked',
    ) {
        expect(port.submitted.at(-1)).toMatchObject({ payload: { input: { status: RecipeStatus.PUBLISHED } } });
        expect(second.result.current.privateFoodRefusal?.lines).toEqual(REFUSED.lines);
        // The sheet opens only on a row it can name (`RecipeEditorSurface`): the reopened draft must still carry the food.
        expect(refusedRowsOf(REFUSED.lines, second.result.current.values)).toEqual([1]);

        if (via === 'parked') {
            expect(port.withdrawn).toContain(seq);
        } else {
            expect(port.withdrawn).not.toContain(seq);
        }

        expect(port.stateOf(seq)).toBeUndefined();
        expect(second.result.current.parked).toBeUndefined();
        expect(second.result.current.saveStatus.kind).not.toBe('syncFailed');
        expect(second.result.current.state.status).toBe('editing');
        expect(second.onExit).not.toHaveBeenCalled();
    }

    it('the save answered before the editor opened again', async () => {
        const { port, saveSeq } = await closedAfterRename();
        act(() => {
            port.sync(saveSeq, SAVED);
        });
        const second = mount({ recipe: SAVED }, undefined, port, undefined);

        expectRefusalShown(second, port, await publishRefusedIn(second, port));
    });

    it('the save still on the wire when the editor opened again from the stale read and the kept draft', async () => {
        const { port, saveSeq, memento } = await closedAfterRename();
        port.claim(saveSeq);
        const second = mount(
            { recipe: PUBLIC_DRAFT, ...(memento === undefined ? {} : { memento }) },
            undefined,
            port,
            undefined,
        );

        act(() => {
            second.result.current.publish('');
        });
        await settle();
        act(() => {
            port.sync(saveSeq, SAVED);
        });
        await settle();
        await settle();
        const seq = port.lastSeq();

        expect(seq).not.toBe(saveSeq);
        act(() => {
            port.park(seq, 400, REFUSED);
        });
        await settle();
        await settle();

        expectRefusalShown(second, port, seq);
    });

    // ⛔ The Publish was sent by the editor the cook closed, and the server's refusal lands on the one they opened again.
    // That editor did not send the write, so it kept the answer aside and showed the refused record as a parked save
    // behind Try again: no sheet, and a Try again that can only be refused again (ruling a369e1852).
    it('⛔ the refusal of a Publish the closed editor sent lands on the reopened one: the sheet, and the record dropped', async () => {
        const first = mount({ recipe: PUBLIC_DRAFT }, undefined, fakePort(), undefined);
        act(() => {
            first.result.current.publish('');
        });
        await settle();
        const refusedSeq = first.port.lastSeq();
        first.unmount();
        const { port } = first;
        const second = mount({ recipe: PUBLIC_DRAFT }, undefined, port, undefined);
        await settle();

        act(() => {
            port.park(refusedSeq, 400, REFUSED);
        });
        await settle();
        await settle();

        expect(second.result.current.privateFoodRefusal?.lines).toEqual(REFUSED.lines);
        expect(refusedRowsOf(REFUSED.lines, second.result.current.values)).toEqual([1]);
        expect(port.withdrawn).toEqual([refusedSeq]);
        expect(port.stateOf(refusedSeq)).toBeUndefined();
        expect(second.result.current.parked).toBeUndefined();
        expect(second.result.current.saveStatus.kind).not.toBe('syncFailed');
        expect(second.onExit).not.toHaveBeenCalled();
    });

    it('its own Publish refused before the outbox told it the record’s number: the sheet, and the lane clear', async () => {
        const view = mount({ recipe: PUBLIC_DRAFT }, undefined, fakePort(), undefined);
        const { port } = view;
        const queue = port.submitExclusive.getMockImplementation();
        port.submitExclusive.mockImplementationOnce(async (intent) => {
            const outcome = await queue!(intent);
            port.park(port.lastSeq(), 400, REFUSED);

            return outcome;
        });

        act(() => {
            view.result.current.publish('');
        });
        await settle();
        await settle();
        await settle();
        const seq = port.lastSeq();

        expect(view.result.current.privateFoodRefusal?.lines).toEqual(REFUSED.lines);
        expect(port.stateOf(seq)).toBeUndefined();
        expect(view.result.current.parked).toBeUndefined();
        expect(view.result.current.state.status).toBe('editing');
        expect(view.result.current.writeInFlight).toBe(false);
    });

    // ⛔ Nobody listens when the refusal lands, so nobody can withdraw it: the outbox drops it as it settles (ruling
    // a369e1852 at the one writer). The editor opened afterwards shows an unpublished draft with no Try again, and its
    // own Publish goes out fresh and meets the sheet.
    it('⛔ the refusal lands with NO editor open: the reopened one offers no Try again, and its Publish shows the sheet', async () => {
        const first = mount({ recipe: PUBLIC_DRAFT }, undefined, fakePort(), undefined);
        act(() => {
            first.result.current.publish('');
        });
        await settle();
        const refusedSeq = first.port.lastSeq();
        first.unmount();
        const { port } = first;
        act(() => {
            port.drop(refusedSeq, 400, REFUSED);
        });
        const second = mount({ recipe: PUBLIC_DRAFT }, undefined, port, undefined);
        await settle();

        expect(port.stateOf(refusedSeq)).toBeUndefined();
        expect(second.result.current.parked).toBeUndefined();
        expect(second.result.current.saveStatus.kind).not.toBe('syncFailed');
        expect(second.result.current.lifecycle).not.toBe('published');

        const seq = await publishRefusedInBy(second, port, (sent) => port.drop(sent, 400, REFUSED));

        expect(seq).not.toBe(refusedSeq);
        expectRefusalShown(second, port, seq, 'dropped');
    });

    it('⛔ a slots-full refusal of a Publish the closed editor sent lands on the reopened one: the ask, and the record dropped', async () => {
        const PRIVATE_DRAFT = { ...PUBLIC_DRAFT, visibility: RecipeVisibility.PRIVATE };
        const first = mount({ recipe: PRIVATE_DRAFT }, undefined, fakePort(), undefined);
        act(() => {
            first.result.current.publish('');
        });
        await settle();
        const refusedSeq = first.port.lastSeq();
        first.unmount();
        const { port } = first;
        const second = mount({ recipe: PRIVATE_DRAFT }, undefined, port, undefined);
        await settle();

        act(() => {
            port.park(refusedSeq, 403, { kind: 'recipeSlotsFull', used: 50, limit: 50 });
        });
        await settle();
        await settle();

        expect(second.result.current.publishBlocked).toEqual({ kind: 'noSlot', total: 50 });
        expect(port.withdrawn).toEqual([refusedSeq]);
        expect(port.stateOf(refusedSeq)).toBeUndefined();
        expect(second.result.current.parked).toBeUndefined();
    });

    it('⛔ a slots-full refusal the outbox already DROPPED opens the ask with no withdrawal asked for', async () => {
        const PRIVATE_DRAFT = { ...PUBLIC_DRAFT, visibility: RecipeVisibility.PRIVATE };
        const view = mount({ recipe: PRIVATE_DRAFT }, undefined, fakePort(), undefined);
        act(() => {
            view.result.current.publish('');
        });
        await settle();
        const seq = view.port.lastSeq();
        act(() => {
            view.port.drop(seq, 403, { kind: 'recipeSlotsFull', used: 50, limit: 50 });
        });
        await settle();

        expect(view.port.withdraw).not.toHaveBeenCalled();
        expect(view.result.current.publishBlocked).toEqual({ kind: 'noSlot', total: 50 });
        expect(view.result.current.parked).toBeUndefined();
        expect(view.result.current.writeInFlight).toBe(false);
    });

    it('a refusal for ANOTHER recipe is not this editor’s to show or drop', async () => {
        const other = mount({ recipe: { ...PUBLIC_DRAFT, id: 'rec_other' } }, undefined, fakePort(), undefined);
        act(() => {
            other.result.current.publish('');
        });
        await settle();
        const otherSeq = other.port.lastSeq();
        other.unmount();
        const { port } = other;
        const second = mount({ recipe: PUBLIC_DRAFT }, undefined, port, undefined);
        await settle();

        act(() => {
            port.park(otherSeq, 400, REFUSED);
        });
        await settle();
        await settle();

        expect(second.result.current.privateFoodRefusal).toBeUndefined();
        expect(port.withdrawn).toEqual([]);
        expect(port.stateOf(otherSeq)).toBe('parked');
    });

    it('the save still queued when the editor opened again with the kept draft', async () => {
        const { port, memento } = await closedAfterRename();
        const second = mount(
            { recipe: PUBLIC_DRAFT, ...(memento === undefined ? {} : { memento }) },
            undefined,
            port,
            undefined,
        );

        expectRefusalShown(second, port, await publishRefusedIn(second, port));
    });
});

/**
 * ADDED for ADR-0089: a draft whose source is a copied web page is private only. The visibility it is sent with is DERIVED
 * (`derivedVisibility`), so every place the editor decides Private reads the link: the gate asks for a slot, the create is
 * sent Private, and "Publish as public" is not a way out. The cook's own choice is left alone.
 */
describe('a draft with a web link as its Source (ADR-0089)', () => {
    const ALLRECIPES = 'https://www.allrecipes.com/recipe/1/soup/';
    const webCopy = () => ({ ...complete(), visibility: RecipeVisibility.PUBLIC, sourceLink: ALLRECIPES });

    it('⛔ Publish asks about a slot though the cook chose Public, because the draft is private only', async () => {
        const { result, port } = mount({}, undefined, fakePort(), 'slots');

        act(() => {
            result.current.setValues(webCopy());
        });
        let outcome: unknown;
        act(() => {
            outcome = result.current.publish('');
        });
        await settle();

        expect(outcome).toEqual({ kind: 'slotsFull' });
        expect(result.current.publishBlocked).toEqual({ kind: 'noSlot' });
        expect(port.submitExclusive).not.toHaveBeenCalled();
        // The cook's own choice is never written: taking the link off brings Public back.
        expect(result.current.values.visibility).toBe(RecipeVisibility.PUBLIC);
    });

    it('⛔ "Publish as public" does nothing for it: no write, the choice and the ask stay', async () => {
        const { result, port } = mount({}, undefined, fakePort(), 'slots');

        act(() => {
            result.current.setValues(webCopy());
        });
        act(() => {
            result.current.publish('');
        });
        await settle();
        act(() => {
            result.current.publishAsPublic();
        });
        await settle();

        expect(port.submitExclusive).not.toHaveBeenCalled();
        expect(result.current.values.visibility).toBe(RecipeVisibility.PUBLIC);
        expect(result.current.publishBlocked).toEqual({ kind: 'noSlot' });
    });

    it('a Publish with a slot free creates it with the statement, Private', async () => {
        const { result, port } = mount({}, undefined, fakePort());

        act(() => {
            result.current.setValues(webCopy());
        });
        act(() => {
            result.current.publish('');
        });
        await settle();

        expect(port.submitted[0]).toMatchObject({
            intentKind: 'create',
            payload: {
                input: {
                    status: 'published',
                    visibility: RecipeVisibility.PRIVATE,
                    statement: { kind: 'public_web', citation: ALLRECIPES },
                },
            },
        });
    });
});

/**
 * ADDED for board P6 (plan makePublicRefusalNotice U3, KTD-5, designer DF-3): the editor reads the SAME `publicRefusalOf` the
 * recipe page reads, over the DRAFT's facts, so it never sends a Public the server refuses. A stored "From another person"
 * recipe has the slots rule and used to be sent Public when the draft said so.
 */
describe('the editor says why Public is refused, and never sends it (P6)', () => {
    const ALLRECIPES = 'https://www.allrecipes.com/recipe/1/soup/';
    const FROM_PERSON = makeRecipeDetail({
        id: 'rec_1',
        currentVersion: 3,
        status: RecipeStatus.PUBLISHED,
        visibility: RecipeVisibility.PRIVATE,
        statementKind: 'fromPerson',
    });

    it('is `none` for a typed recipe, and the web-page reason once a link is pasted', () => {
        const { result } = mount();

        expect(result.current.publicRefusal).toBe('none');

        act(() => {
            result.current.setValues({ ...complete(), sourceLink: ALLRECIPES });
        });

        expect(result.current.publicRefusal).toBe('policy.webPage');
    });

    it('is the fromPerson reason for a stored "From another person" recipe, whatever the draft holds', () => {
        const { result } = mount({ recipe: FROM_PERSON });

        expect(result.current.publicRefusal).toBe('fromPerson');

        act(() => {
            result.current.setValues({ ...result.current.values, visibility: RecipeVisibility.PUBLIC });
        });

        expect(result.current.publicRefusal).toBe('fromPerson');
        // The cook's own choice is left alone; only what is SENT is derived.
        expect(result.current.values.visibility).toBe(RecipeVisibility.PUBLIC);
    });

    it('⛔ a stored "From another person" recipe is SENT Private though the draft says Public', async () => {
        const { result, port } = mount({ recipe: FROM_PERSON });

        act(() => {
            result.current.setValues({
                ...result.current.values,
                title: 'Gran’s stew',
                visibility: RecipeVisibility.PUBLIC,
            });
        });
        act(() => {
            result.current.publish('');
        });
        await settle();

        // An update leaves `visibility` out when it is unchanged from what the server holds (Private), so the proof is the write,
        // its content, and that no write anywhere carried Public.
        const sent = port.submitted.map(
            (entry) => (entry.payload as { input: { visibility?: string; title?: string } }).input,
        );

        expect(sent.length).toBeGreaterThan(0);
        expect(sent[0]).toMatchObject({ title: 'Gran’s stew' });
        expect(sent.map((input) => input.visibility ?? RecipeVisibility.PRIVATE)).toEqual(
            sent.map(() => RecipeVisibility.PRIVATE),
        );
    });

    // Staff review of 57c15425c: a PUBLIC recipe of a kind this app cannot name is neither unpublished nor shown as Private.
    it('⛔ a stored PUBLIC recipe with an unrecognised statement: no reason, Public stays selected, Save sends no visibility write', async () => {
        const recipe = makeRecipeDetail({
            id: 'rec_1',
            currentVersion: 3,
            status: RecipeStatus.PUBLISHED,
            visibility: RecipeVisibility.PUBLIC,
            statementKind: UNRECOGNISED_STATEMENT_KIND,
        });
        const { result, port } = mount({ recipe });

        expect(result.current.publicRefusal).toBe('none');
        expect(result.current.values.visibility).toBe(RecipeVisibility.PUBLIC);

        act(() => {
            result.current.setValues({ ...result.current.values, title: 'Edited' });
        });
        act(() => {
            result.current.saveChanges('');
        });
        await settle();

        const sent = port.submitted.map((entry) => (entry.payload as { input: { visibility?: string } }).input);

        expect(sent.length).toBeGreaterThan(0);
        expect(sent.map((input) => input.visibility)).not.toContain(RecipeVisibility.PRIVATE);
    });

    it('a stored PUBLIC recipe with a pasted link still shows the web-page reason', () => {
        const recipe = makeRecipeDetail({
            id: 'rec_1',
            currentVersion: 3,
            status: RecipeStatus.PUBLISHED,
            visibility: RecipeVisibility.PUBLIC,
        });
        const { result } = mount({ recipe });

        act(() => {
            result.current.setValues({ ...result.current.values, sourceLink: ALLRECIPES });
        });

        expect(result.current.publicRefusal).toBe('policy.webPage');
    });

    // Staff review of 65ad26cbe: the blocked sheet's "Publish as public" was a dead control for a refused recipe. The hook
    // guard is the same one function every Public offer reads, so a stray call does nothing.
    it.each([
        ['a "From another person" recipe', { statementKind: 'fromPerson' as const }],
        ['a book recipe', { sourceType: RecipeSourceType.IMPORTED_PHYSICAL, sourceKind: 'book' as const }],
    ])('⛔ %s at the slot cap: publishAsPublic does nothing', async (_name, over) => {
        const recipe = makeRecipeDetail({
            id: 'rec_1',
            currentVersion: 3,
            status: RecipeStatus.PUBLISHED,
            visibility: RecipeVisibility.PRIVATE,
            ...over,
        });
        const { result, port } = mount({ recipe }, undefined, fakePort(), 'slots');

        act(() => {
            result.current.setValues({ ...result.current.values, title: 'Edited' });
        });
        act(() => {
            result.current.publish('');
        });
        await settle();
        expect(result.current.publishBlocked).toEqual({ kind: 'noSlot' });

        act(() => {
            result.current.publishAsPublic();
        });
        await settle();

        expect(result.current.publishBlocked).toEqual({ kind: 'noSlot' });
        expect(result.current.values.visibility).toBe(RecipeVisibility.PRIVATE);
        expect(port.submitExclusive).not.toHaveBeenCalled();
    });

    it('⛔ both cards refused (a web link, and no private slot): Publish asks noSlot and sends nothing, Keep as draft keeps the draft', async () => {
        const { result, port } = mount({}, undefined, fakePort(), 'slots');

        act(() => {
            result.current.setValues({ ...complete(), sourceLink: ALLRECIPES });
        });

        expect(result.current.publicRefusal).toBe('policy.webPage');

        act(() => {
            result.current.publish('');
        });
        await settle();

        expect(result.current.publishBlocked).toEqual({ kind: 'noSlot' });
        expect(port.submitExclusive).not.toHaveBeenCalled();

        act(() => {
            result.current.keepAsDraft();
        });
        await settle();

        expect(result.current.publishBlocked).toBeUndefined();
        expect(result.current.values.sourceLink).toBe(ALLRECIPES);
        expect(port.submitExclusive).not.toHaveBeenCalled();
    });
});

/**
 * A row editor's Cancel puts back what the row held when it opened, and the cook's own words ("You wrote") are the
 * server's copy of the line. A line a paste read in has a review verdict and a source line on the server from the create
 * on, so the recipe is a never-published draft that holds a NEEDS_REVIEW line. An idle or app-hide checkpoint that sends
 * the half-edited line makes the server drop that line's source and flag, which Cancel cannot bring back. So while a row
 * editor is open (its hold is raised) those checkpoints wait, and the release runs the one that was deferred.
 */
describe('a row editor holds the draft’s server checkpoints', () => {
    const REVIEW_LINE = makeIngredientView({ ingredientId: 'chick', name: 'chick', resolutionStatus: 'NEEDS_REVIEW' });
    const WITH_REVIEW_LINE = makeRecipeDetail({
        id: 'rec_1',
        currentVersion: 3,
        status: RecipeStatus.DRAFT,
        ingredients: [REVIEW_LINE],
    });

    it('is a never-published draft that holds a line needing review (the paste path’s result after the create)', () => {
        const { result } = mount({ recipe: WITH_REVIEW_LINE });

        expect(result.current.lifecycle).toBe('neverPublished');
        expect(result.current.values.ingredients[0]).toMatchObject({ resolutionStatus: 'NEEDS_REVIEW' });
    });

    it('⛔ sends nothing at the idle checkpoint or the app-hide while the hold is raised, and one update at its release', async () => {
        const hold = createHold();
        const { result, port } = mount({ recipe: WITH_REVIEW_LINE }, undefined, undefined, undefined, hold);
        const [line] = result.current.values.ingredients;

        hold.set(true);
        act(() => {
            result.current.setValues({
                ...result.current.values,
                ingredients: [{ ...line!, quantity: 9 }],
            });
        });
        act(() => {
            result.current.checkpoint('appHidden');
            vi.advanceTimersByTime(SERVER_CHECKPOINT_IDLE_MS);
        });
        await settle();

        expect(port.submitted).toEqual([]);

        // Done: the editor closes with the edit kept, and the deferred checkpoint runs once.
        act(() => {
            hold.set(false);
        });
        await settle();

        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['update']);
        expect(port.submitted[0]).toMatchObject({
            payload: { input: { ingredients: [expect.objectContaining({ quantity: { kind: 'exact', value: 9 } })] } },
        });
    });

    it('sends nothing at all when Cancel put the line back, because the draft is what the server holds', async () => {
        const hold = createHold();
        const { result, port } = mount({ recipe: WITH_REVIEW_LINE }, undefined, undefined, undefined, hold);
        const before = result.current.values;

        hold.set(true);
        act(() => {
            result.current.setValues({ ...before, ingredients: [{ ...before.ingredients[0]!, quantity: 9 }] });
        });
        act(() => {
            vi.advanceTimersByTime(SERVER_CHECKPOINT_IDLE_MS);
        });
        act(() => {
            result.current.setValues(before);
            hold.set(false);
        });
        await settle();

        expect(port.submitted).toEqual([]);
    });

    it('a leave still saves while the hold is raised', async () => {
        const hold = createHold();
        const { result, port } = mount({ recipe: WITH_REVIEW_LINE }, undefined, undefined, undefined, hold);
        const [line] = result.current.values.ingredients;

        hold.set(true);
        act(() => {
            result.current.setValues({ ...result.current.values, ingredients: [{ ...line!, quantity: 9 }] });
        });
        act(() => {
            result.current.checkpoint('editorExit');
        });
        await settle();

        expect(port.submitted.map((intent) => intent.intentKind)).toEqual(['update']);
    });
});

/** ADR-0100: the Source row's own sheet queues its answer into the next write, and a refusal of it is data, not a retry. */
describe("the Source row's own sheet (ADR-0100)", () => {
    const fromPerson = {
        statement: { kind: 'fromPerson', wording: { version: 'statementFromPerson.v2', locale: 'en' } },
        visibility: RecipeVisibility.PRIVATE,
    } as const;

    it('⛔ an answer draws the row at once, moves the draft to Private and rides the next write', async () => {
        const { result, port } = mount();

        act(() => {
            result.current.setValues({ ...complete(), visibility: RecipeVisibility.PUBLIC });
        });
        act(() => {
            result.current.answerRowStatement(fromPerson, 'firstAnswer');
        });
        await settle();

        expect(port.submitted[0]).toMatchObject({
            payload: { input: { visibility: RecipeVisibility.PRIVATE, statement: { kind: 'fromPerson' } } },
        });
        expect(result.current.values.visibility).toBe(RecipeVisibility.PRIVATE);
    });

    it('⛔ an answer on a stored draft the cook changed nothing else in is still sent at the next checkpoint (it is not lost)', async () => {
        const stored = makeRecipeDetail({ id: 'rec_1', currentVersion: 3, status: RecipeStatus.DRAFT });
        const view = mount({ recipe: stored });

        act(() => {
            view.result.current.answerRowStatement(fromPerson, 'firstAnswer');
        });
        await settle();

        expect(view.port.submitted[0]).toMatchObject({
            intentKind: 'update',
            payload: { input: { statement: { kind: 'fromPerson' } } },
        });
    });

    it('⛔ a Publish refused for the lock does not finish: the cook stays, the rest is saved as a draft, nothing publishes behind their back', async () => {
        const stored = makeRecipeDetail({
            id: 'rec_1',
            currentVersion: 3,
            status: RecipeStatus.DRAFT,
            visibility: RecipeVisibility.PRIVATE,
        });
        const view = mount({ recipe: stored });
        view.rereadRecipe.mockResolvedValue(stored);

        typeTitle(view.result, 'Renamed soup');
        act(() => {
            view.result.current.publish('');
        });
        await settle();
        expect(view.port.submitted[0]).toMatchObject({ payload: { input: { status: 'published' } } });
        const sentBefore = view.port.submitted.length;

        act(() => {
            view.port.park(view.port.lastSeq(), 403, { kind: 'recipeSourceLocked' });
        });
        await settle();
        await settle();

        expect(view.result.current.sourceLockRefused).toBe(true);
        expect(view.result.current.rowStated).toBeUndefined();
        expect(view.onExit).not.toHaveBeenCalled();
        // The rest of the draft went again, with no step toward Published or Public, and nobody left.
        const resent = view.port.submitted.slice(sentBefore);

        expect(resent).toHaveLength(1);
        expect(resent[0]).toMatchObject({ payload: { input: { title: 'Renamed soup' } } });
        expect(JSON.stringify(resent[0]?.payload)).not.toMatch(/"status":"published"|"visibility":"public"/u);

        // The refused answer is forgotten: a later checkpoint does not send it again.
        typeTitle(view.result, 'Renamed again');
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();

        expect(JSON.stringify(view.port.submitted.slice(sentBefore + 1))).not.toContain('statement');
    });

    describe('after a lock refusal the editor reads the recipe, and never writes to learn it', () => {
        const stored = makeRecipeDetail({ id: 'rec_1', currentVersion: 3, status: RecipeStatus.DRAFT });
        const locked = makeRecipeDetail({
            id: 'rec_1',
            currentVersion: 3,
            status: RecipeStatus.DRAFT,
            sourceConfirmed: true,
            statementKind: 'fromPerson',
        });

        const refuseAnswer = async (view: ReturnType<typeof mount>) => {
            act(() => {
                view.result.current.answerRowStatement(fromPerson, 'firstAnswer');
            });
            await settle();
            const sentBefore = view.port.submitted.length;

            act(() => {
                view.port.park(view.port.lastSeq(), 403, { kind: 'recipeSourceLocked' });
            });
            await settle();
            await settle();

            return sentBefore;
        };

        it('⛔ with nothing else changed it reads once, submits no write, and the stored recipe is the locked one (a staff correction at the same version)', async () => {
            const view = mount({ recipe: stored });
            view.rereadRecipe.mockResolvedValue(locked);

            const sentBefore = await refuseAnswer(view);

            expect(view.rereadRecipe).toHaveBeenCalledExactlyOnceWith('rec_1');
            expect(view.port.submitted.slice(sentBefore)).toEqual([]);
            expect(view.result.current.sourceLockRefused).toBe(true);
            expect(view.result.current.storedRecipe).toMatchObject({
                sourceConfirmed: true,
                statementKind: 'fromPerson',
            });
        });

        it('⛔ with other edits it reads first, then sends one write with those edits and no statement', async () => {
            const view = mount({ recipe: stored });
            view.rereadRecipe.mockResolvedValue(locked);

            typeTitle(view.result, 'Renamed soup');
            const sentBefore = await refuseAnswer(view);
            const resent = view.port.submitted.slice(sentBefore);

            expect(view.rereadRecipe).toHaveBeenCalledOnce();
            expect(resent).toHaveLength(1);
            expect(resent[0]).toMatchObject({ payload: { input: { title: 'Renamed soup' } } });
            expect(JSON.stringify(resent[0]?.payload)).not.toContain('statement');
        });

        it('⛔ a read at another version is another editor’s work: nothing is adopted, and the edits go at the old version for the conflict path', async () => {
            const view = mount({ recipe: stored });
            view.rereadRecipe.mockResolvedValue({ ...locked, currentVersion: 4 });

            typeTitle(view.result, 'Renamed soup');
            const sentBefore = await refuseAnswer(view);
            const resent = view.port.submitted.slice(sentBefore);

            expect(view.result.current.storedRecipe).toMatchObject({ currentVersion: 3 });
            expect(view.result.current.storedRecipe?.sourceConfirmed).not.toBe(true);
            expect(resent).toHaveLength(1);
            expect(resent[0]).toMatchObject({ payload: { input: { expectedVersion: 3 } } });
        });

        it('⛔ a failure while adopting the read is reported, and the cook’s edits still go', async () => {
            const view = mount({ recipe: stored });
            const broken = new Error('adopt failed');
            view.rereadRecipe.mockResolvedValue(locked);
            vi.mocked(view.drafts.adopt).mockImplementation(() => {
                throw broken;
            });

            typeTitle(view.result, 'Renamed soup');
            const sentBefore = await refuseAnswer(view);
            const resent = view.port.submitted.slice(sentBefore);

            expect(view.reportError).toHaveBeenCalledWith(broken, { operation: 'recipeSourceReread' });
            expect(resent).toHaveLength(1);
            expect(resent[0]).toMatchObject({ payload: { input: { title: 'Renamed soup' } } });
        });

        it('⛔ a failed read adopts nothing and keeps the notice, and the cook’s edits still go (one write, the title, no statement)', async () => {
            const view = mount({ recipe: stored });
            const offline = new Error('offline');
            view.rereadRecipe.mockRejectedValue(offline);

            typeTitle(view.result, 'Renamed soup');
            const sentBefore = await refuseAnswer(view);
            const resent = view.port.submitted.slice(sentBefore);

            // A failed read is reported, not swallowed: a miswired read port must reach error reporting.
            expect(view.reportError).toHaveBeenCalledWith(offline, { operation: 'recipeSourceReread' });

            expect(resent).toHaveLength(1);
            expect(resent[0]).toMatchObject({ payload: { input: { title: 'Renamed soup' } } });
            expect(JSON.stringify(resent[0]?.payload)).not.toContain('statement');
            expect(view.result.current.sourceLockRefused).toBe(true);
            expect(view.result.current.storedRecipe?.sourceConfirmed).not.toBe(true);
        });

        it('⛔ a read that lands after the server facts moved is ignored', async () => {
            const view = mount({ recipe: stored });
            let land: ((detail: RecipeDetail) => void) | undefined;
            view.rereadRecipe.mockReturnValue(
                new Promise<RecipeDetail>((resolve) => {
                    land = resolve;
                }),
            );
            typeTitle(view.result, 'Renamed soup');
            await refuseAnswer(view);

            // Another answer taught the editor the recipe at a later version while the read was out.
            act(() => {
                view.port.sync(view.port.lastSeq(), makeRecipeDetail({ id: 'rec_1', currentVersion: 5 }));
            });
            await settle();
            const sentBefore = view.port.submitted.length;
            act(() => {
                land?.(locked);
            });
            await settle();

            expect(view.result.current.storedRecipe).toMatchObject({ currentVersion: 5 });
            expect(view.result.current.storedRecipe?.sourceConfirmed).not.toBe(true);
            // Nothing is adopted from the late read and nothing is sent after it: the one write is the refused one (its
            // title, the answer, version 3), and the sync already took the title, so no edit is left to resend.
            expect(view.port.submitted).toHaveLength(sentBefore);
            expect(view.port.submitted).toHaveLength(1);
            expect(view.port.submitted[0]).toMatchObject({
                payload: { id: 'rec_1', input: { title: 'Renamed soup', expectedVersion: 3 } },
            });

            // The next edit goes at the version the editor learned (5), not the late read's (3).
            typeTitle(view.result, 'Third soup');
            act(() => {
                view.result.current.saveChanges('');
            });
            await settle();

            expect(view.port.submitted).toHaveLength(2);
            expect(view.port.submitted[1]).toMatchObject({
                payload: { id: 'rec_1', input: { title: 'Third soup', expectedVersion: 5 } },
            });
        });
    });

    it('⛔ the lock notice stays through the automatic resend and clears at the cook’s next Publish', async () => {
        const stored = makeRecipeDetail({ id: 'rec_1', currentVersion: 3, status: RecipeStatus.DRAFT });
        const view = mount({ recipe: stored });
        view.rereadRecipe.mockResolvedValue(stored);

        typeTitle(view.result, 'Renamed soup');
        act(() => {
            view.result.current.publish('');
        });
        await settle();
        act(() => {
            view.port.park(view.port.lastSeq(), 403, { kind: 'recipeSourceLocked' });
        });
        await settle();
        await settle();

        expect(view.result.current.sourceLockRefused).toBe(true);
        expect(view.result.current.sourceLockRefusals).toBe(1);

        act(() => {
            view.result.current.publish('');
        });

        expect(view.result.current.sourceLockRefused).toBe(false);
    });

    it('⛔ a background draft save that succeeds does not clear the lock notice: only the cook’s next Publish or Save does', async () => {
        const stored = makeRecipeDetail({ id: 'rec_1', currentVersion: 3, status: RecipeStatus.DRAFT });
        const view = mount({ recipe: stored });
        view.rereadRecipe.mockResolvedValue(stored);

        typeTitle(view.result, 'Renamed soup');
        act(() => {
            view.result.current.publish('');
        });
        await settle();
        act(() => {
            view.port.park(view.port.lastSeq(), 403, { kind: 'recipeSourceLocked' });
        });
        await settle();
        await settle();
        expect(view.result.current.sourceLockRefused).toBe(true);

        typeTitle(view.result, 'Renamed soup again');
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();
        await settle();

        expect(view.port.submitted.length).toBeGreaterThan(1);
        expect(view.result.current.sourceLockRefused).toBe(true);
    });

    it('⛔ a Save on a published recipe refused for the lock stays published: the resend is no draft write and the editor stays open', async () => {
        const published = makeRecipeDetail({
            id: 'rec_1',
            currentVersion: 3,
            status: RecipeStatus.PUBLISHED,
            firstPublishedAt: '2026-11-01T00:00:00.000Z',
        });
        const view = mount({ recipe: published });
        view.rereadRecipe.mockResolvedValue(published);

        typeTitle(view.result, 'Renamed soup');
        act(() => {
            view.result.current.saveChanges('');
        });
        await settle();
        const sentBefore = view.port.submitted.length;

        act(() => {
            view.port.park(view.port.lastSeq(), 403, { kind: 'recipeSourceLocked' });
        });
        await settle();
        await settle();

        expect(view.result.current.sourceLockRefused).toBe(true);
        expect(view.onExit).not.toHaveBeenCalled();
        expect(JSON.stringify(view.port.submitted.slice(sentBefore))).not.toContain('"status":"draft"');
    });

    it('"I wrote this" in the change sheet clears the stored answer: it is held as the absence of one', () => {
        const { result } = mount();

        act(() => {
            result.current.answerRowStatement(
                {
                    statement: { kind: 'authored', wording: { version: 'statementAuthored.v1', locale: 'en' } },
                    visibility: RecipeVisibility.PUBLIC,
                },
                'change',
            );
        });

        expect(result.current.rowStated).toEqual({ statement: null, locks: false });
    });

    describe('the row holds the rule\u2019s answer once (answerLocks)', () => {
        const book = {
            kind: 'book',
            citation: 'Salt Fat Acid Heat',
            wording: { version: 'statementBook.v2', locale: 'en' },
        } as const;
        const paid = {
            kind: 'paid_site',
            citation: 'Sam',
            wording: { version: 'statementPaidSite.v1', locale: 'en' },
        } as const;
        const person = { kind: 'fromPerson', wording: { version: 'statementFromPerson.v2', locale: 'en' } } as const;

        it.each([
            ['a book from the first answer on a draft', book, 'firstAnswer', false],
            ['a book from the change sheet on a draft', book, 'change', false],
            ['a book from the downgrade, which confirms', book, 'downgrade', true],
            ['a paid website from the first answer (it locks when stated)', paid, 'firstAnswer', true],
            ['another person from the change sheet (it locks when stated)', person, 'change', true],
        ] as const)('%s: locks %s', (_name, statement, sheet, locks) => {
            const { result } = mount();

            act(() => {
                result.current.answerRowStatement({ statement, visibility: RecipeVisibility.PRIVATE }, sheet);
            });

            expect(result.current.rowStated?.locks).toBe(locks);
        });

        it('a book from the change sheet over a recipe whose source is already confirmed locks (the recipe\u2019s own fact is read)', () => {
            const { result } = mount({
                recipe: makeRecipeDetail({ id: 'rec_1', status: RecipeStatus.DRAFT, sourceConfirmed: true }),
            });

            act(() => {
                result.current.answerRowStatement({ statement: book, visibility: RecipeVisibility.PRIVATE }, 'change');
            });

            expect(result.current.rowStated?.locks).toBe(true);
        });
    });

    describe('two Source-row answers, one after the other', () => {
        const book = {
            kind: 'book',
            citation: 'Salt Fat Acid Heat',
            wording: { version: 'statementBook.v2', locale: 'en' },
        } as const;
        const person = { kind: 'fromPerson', wording: { version: 'statementFromPerson.v2', locale: 'en' } } as const;
        const draftRecipe = (currentVersion: number) =>
            makeRecipeDetail({ id: 'rec_1', status: RecipeStatus.DRAFT, currentVersion });

        it('a pending write is replaced losslessly: the second answer rides the replacing record', async () => {
            const { result, port } = mount({ recipe: draftRecipe(3) });

            act(() => {
                result.current.answerRowStatement(
                    { statement: book, visibility: RecipeVisibility.PRIVATE },
                    'firstAnswer',
                );
            });
            await settle();
            act(() => {
                result.current.answerRowStatement(
                    { statement: person, visibility: RecipeVisibility.PRIVATE },
                    'change',
                );
            });
            await settle();

            expect(port.submitted).toHaveLength(2);
            expect(port.submitted[1]).toMatchObject({ payload: { input: { statement: { kind: 'fromPerson' } } } });
            expect(result.current.rowStated?.statement).toEqual(person);

            act(() => {
                port.sync(port.lastSeq(), draftRecipe(4));
            });
            await settle();

            expect(result.current.rowStated).toBeUndefined();
        });

        it('⛔ a second answer given while the first write is on the wire is sent after it lands, never lost', async () => {
            const { result, port } = mount({ recipe: draftRecipe(3) });

            act(() => {
                result.current.answerRowStatement(
                    { statement: book, visibility: RecipeVisibility.PRIVATE },
                    'firstAnswer',
                );
            });
            await settle();
            const firstSeq = port.lastSeq();
            port.claim(firstSeq);
            act(() => {
                result.current.answerRowStatement(
                    { statement: person, visibility: RecipeVisibility.PRIVATE },
                    'change',
                );
            });
            await settle();

            expect(port.submitted).toHaveLength(1);

            act(() => {
                port.sync(firstSeq, draftRecipe(4));
            });
            await settle();

            // The first landing did not carry the second answer, so the row still holds it and a second write sends it.
            expect(result.current.rowStated?.statement).toEqual(person);
            expect(port.submitted).toHaveLength(2);
            expect(port.submitted[1]).toMatchObject({ payload: { input: { statement: { kind: 'fromPerson' } } } });

            act(() => {
                port.sync(port.lastSeq(), draftRecipe(5));
            });
            await settle();

            expect(result.current.rowStated).toBeUndefined();
        });
    });

    it('⛔ a refused answer is dropped, the refusal is told, and the rest of the draft goes again', async () => {
        const { result, port } = mount();

        act(() => {
            result.current.setValues(complete());
        });
        act(() => {
            result.current.answerRowStatement(fromPerson, 'firstAnswer');
        });
        await settle();
        const first = port.submitted.length;

        act(() => {
            port.park(port.lastSeq(), 403, { kind: 'recipeSourceLocked' });
        });
        await settle();
        await settle();

        expect(result.current.sourceLockRefused).toBe(true);
        expect(result.current.rowStated).toBeUndefined();
        expect(port.submitted.length).toBeGreaterThan(first);
        expect(port.submitted.at(-1)?.payload).not.toHaveProperty('input.statement');
    });
});

/**
 * ADR-0095: a Publish that ends public asks where the recipe is from, once, after validation and before the slots question;
 * the answer rides the publishing write; and the passive line is sent only where it is drawn.
 */
describe('the source question on Publish (ADR-0095)', () => {
    const pasted = () => ({ ...complete(), visibility: RecipeVisibility.PUBLIC, pasted: true as const });
    const authored = {
        statement: { kind: 'authored', wording: { version: 'statementAuthored.v1', locale: 'en' } },
        visibility: RecipeVisibility.PUBLIC,
    } as const;
    const book = {
        statement: { kind: 'book', citation: 'Joy of Cooking', wording: { version: 'statementBook.v1', locale: 'en' } },
        visibility: RecipeVisibility.PRIVATE,
    } as const;

    it('⛔ a public Publish after a paste opens the sheet and sends nothing', async () => {
        const { result, port } = mount();

        act(() => {
            result.current.setValues(pasted());
        });
        let outcome: unknown;
        act(() => {
            outcome = result.current.publish('');
        });
        await settle();

        expect(outcome).toEqual({ kind: 'statementNeeded' });
        expect(result.current.statementAsk).toBe(true);
        expect(port.submitExclusive).not.toHaveBeenCalled();
    });

    it('a refused Publish is refused first: the sheet does not open over a missing title', async () => {
        const { result } = mount();

        act(() => {
            result.current.setValues({ ...pasted(), title: '' });
        });
        let outcome: { kind: string } | undefined;
        act(() => {
            outcome = result.current.publish('');
        });

        expect(outcome?.kind).toBe('refused');
        expect(result.current.statementAsk).toBe(false);
    });

    it('a typed recipe is never asked: the passive line is drawn and sent instead', async () => {
        const { result, port } = mount();

        act(() => {
            result.current.setValues({ ...complete(), visibility: RecipeVisibility.PUBLIC });
        });

        expect(result.current.confirmLineShown).toBe(true);

        act(() => {
            result.current.publish('');
        });
        await settle();

        expect(result.current.statementAsk).toBe(false);
        expect(port.submitted[0]).toMatchObject({
            payload: { input: { status: 'published', publicConfirmation: { version: 'publicConfirm.v1' } } },
        });
    });

    // The server knows what this device does not (a paste on another device): its `400 STATEMENT_REQUIRED` for a Publish that
    // asked nothing opens the same sheet, and the answer sends the draft again.
    it('⛔ a Publish the server refuses as STATEMENT_REQUIRED leaves the outbox, opens the sheet, and the answer re-sends it', async () => {
        const { result, port } = mount();

        act(() => {
            result.current.setValues({ ...complete(), visibility: RecipeVisibility.PUBLIC });
        });
        act(() => {
            result.current.publish('');
        });
        await settle();
        const seq = port.lastSeq();
        act(() => {
            port.park(seq, 400, { kind: 'recipeStatementRequired' });
        });
        await settle();
        await settle();

        expect(port.withdrawn).toEqual([seq]);
        expect(result.current.statementAsk).toBe(true);
        expect(result.current.parked).toBeUndefined();
        expect(result.current.saveStatus.kind).not.toBe('syncFailed');

        act(() => {
            result.current.answerStatement(authored);
        });
        await settle();

        expect(result.current.statementAsk).toBe(false);
        expect(port.submitted).toHaveLength(2);
        expect(port.submitted[1]).toMatchObject({
            payload: { input: { status: 'published', statement: { kind: 'authored' } } },
        });
    });

    // The service refused the session's statement (`403 SOURCE_LOCKED`: another device stored "From another person"). Try again
    // used to send the same statement and meet the same refusal, so the cook's other edits never synced.
    it('⛔ Try again after a 403 on a write that carried a statement does not send that statement again', async () => {
        const { result, port } = mount();

        act(() => {
            result.current.setValues(pasted());
        });
        act(() => {
            result.current.publish('');
        });
        act(() => {
            result.current.answerStatement(authored);
        });
        await settle();

        expect(port.submitted[0]).toMatchObject({ payload: { input: { statement: { kind: 'authored' } } } });

        act(() => {
            port.park(port.lastSeq(), 403);
        });
        await settle();
        act(() => {
            result.current.retry();
        });
        await settle();
        await settle();

        // The refused answer is forgotten and is NOT sent again: the sheet asks against the recipe as it is now.
        expect(port.submitted).toHaveLength(1);
        expect(result.current.statementAsk).toBe(true);
    });

    it('"I wrote this" publishes public with the statement and NO separate confirmation, and the draft is marked pasted', async () => {
        const { result, port } = mount();

        act(() => {
            result.current.setValues(pasted());
        });
        act(() => {
            result.current.publish('');
        });
        act(() => {
            result.current.answerStatement(authored);
        });
        await settle();

        expect(result.current.statementAsk).toBe(false);
        expect(result.current.confirmLineShown).toBe(false);
        const { input } = (port.submitted[0]?.payload ?? {}) as { input: Record<string, unknown> };
        expect(input).toMatchObject({
            status: 'published',
            visibility: RecipeVisibility.PUBLIC,
            contentPasted: true,
            statement: { kind: 'authored' },
        });
        expect(input).not.toHaveProperty('publicConfirmation');
    });

    it('⛔ a third-party answer moves the draft to Private, sends its statement, and asks only once', async () => {
        const { result, port } = mount();

        act(() => {
            result.current.setValues(pasted());
        });
        act(() => {
            result.current.publish('');
        });
        act(() => {
            result.current.answerStatement(book);
        });
        await settle();

        expect(result.current.values.visibility).toBe(RecipeVisibility.PRIVATE);
        expect(result.current.statementAsk).toBe(false);
        expect(port.submitted[0]).toMatchObject({
            payload: {
                input: { status: 'published', visibility: RecipeVisibility.PRIVATE, statement: { kind: 'book' } },
            },
        });
    });

    it('the Publish sheet\u2019s paid-site answer wins over a row sheet answer held at the same time', () => {
        const { result } = mount();
        const bookRow = {
            statement: {
                kind: 'book',
                citation: 'Salt Fat Acid Heat',
                wording: { version: 'statementBook.v2', locale: 'en' },
            },
            visibility: RecipeVisibility.PRIVATE,
        } as const;
        const paid = {
            statement: {
                kind: 'paid_site',
                citation: 'Sam’s Subscription Kitchen',
                wording: { version: 'statementPaidSite.v1', locale: 'en' },
            },
            visibility: RecipeVisibility.PRIVATE,
        } as const;

        act(() => {
            result.current.setValues(pasted());
        });
        act(() => {
            result.current.publish('');
        });
        act(() => {
            result.current.answerRowStatement(bookRow, 'firstAnswer');
        });

        expect(result.current.rowStated).toEqual({ statement: bookRow.statement, locks: false });

        act(() => {
            result.current.answerStatement(paid);
        });

        expect(result.current.rowStated).toEqual({ statement: paid.statement, locks: true });
    });

    it('⛔ a paid-site answer is held as stated from the confirm, goes out Private with its statement, and is not stated before', async () => {
        const { result, port } = mount();
        const paid = {
            statement: {
                kind: 'paid_site',
                citation: 'Sam’s Subscription Kitchen',
                wording: { version: 'statementPaidSite.v1', locale: 'en' },
            },
            visibility: RecipeVisibility.PRIVATE,
        } as const;

        act(() => {
            result.current.setValues(pasted());
        });
        act(() => {
            result.current.publish('');
        });

        expect(result.current.rowStated).toBeUndefined();

        act(() => {
            result.current.answerStatement(paid);
        });
        await settle();

        expect(result.current.rowStated).toEqual({ statement: paid.statement, locks: true });
        expect(port.submitted[0]).toMatchObject({
            payload: {
                input: {
                    status: 'published',
                    visibility: RecipeVisibility.PRIVATE,
                    statement: { kind: 'paid_site', citation: 'Sam’s Subscription Kitchen' },
                },
            },
        });
    });

    it('dismissing the sheet sends nothing and leaves the draft as it was', async () => {
        const { result, port } = mount();

        act(() => {
            result.current.setValues(pasted());
        });
        act(() => {
            result.current.publish('');
        });
        act(() => {
            result.current.dismissStatement();
        });
        await settle();

        expect(result.current.statementAsk).toBe(false);
        expect(result.current.values.visibility).toBe(RecipeVisibility.PUBLIC);
        expect(port.submitExclusive).not.toHaveBeenCalled();
    });

    it('an answer with no ask standing does nothing', async () => {
        const { result, port } = mount();

        act(() => {
            result.current.setValues(pasted());
        });
        act(() => {
            result.current.answerStatement(book);
        });
        await settle();

        expect(result.current.values.visibility).toBe(RecipeVisibility.PUBLIC);
        expect(port.submitExclusive).not.toHaveBeenCalled();
    });

    it('"Publish privately" publishes Private with no statement', async () => {
        const { result, port } = mount();

        act(() => {
            result.current.setValues(pasted());
        });
        act(() => {
            result.current.publish('');
        });
        act(() => {
            result.current.answerStatement({ visibility: RecipeVisibility.PRIVATE });
        });
        await settle();

        const { input } = (port.submitted[0]?.payload ?? {}) as { input: Record<string, unknown> };
        expect(input).not.toHaveProperty('statement');
        expect(input).toMatchObject({ visibility: RecipeVisibility.PRIVATE });
    });
});

/** ADR-0095: a wording is the client's word that it showed it, and the Source row shows none. */
describe('the Source row’s link sends no wording (ADR-0095)', () => {
    it('⛔ a publishing write for a pasted link states the citation and nothing it did not show', async () => {
        const { result, port } = mount();

        act(() => {
            result.current.setValues({ ...complete(), sourceLink: 'https://www.allrecipes.com/recipe/1/soup/' });
        });
        act(() => {
            result.current.publish('');
        });
        await settle();

        const { input } = (port.submitted[0]?.payload ?? {}) as { input: { statement?: Record<string, unknown> } };

        expect(input.statement).toEqual({ kind: 'public_web', citation: 'https://www.allrecipes.com/recipe/1/soup/' });
    });
});

const STORED_PAGE = 'https://www.bbcgoodfood.com/recipes/soup';
const storedFromPage = () =>
    makeRecipeDetail({
        id: 'rec_1',
        currentVersion: 3,
        status: RecipeStatus.DRAFT,
        visibility: RecipeVisibility.PRIVATE,
        sourceType: 'imported_public',
        sourceKind: 'public_web',
        sourceUrl: STORED_PAGE,
    });

/** qse #488 round 2, finding 4: what a SOURCE_LOCKED refusal and the row's answers do to the draft. */
describe('the Source lock refusal and the row answer’s side effects (qse #488 round 2)', () => {
    const TYPED_PAGE = 'https://www.allrecipes.com/recipe/1/soup/';
    const fromPerson = {
        statement: { kind: 'fromPerson', wording: { version: 'statementFromPerson.v2', locale: 'en' } },
        visibility: RecipeVisibility.PRIVATE,
    } as const;

    it('⛔ a refused write puts the field back to the stored link and forgets the answer, so the next write sends neither', async () => {
        const stored = storedFromPage();
        const view = mount({ recipe: stored });
        view.rereadRecipe.mockResolvedValue(stored);

        act(() => {
            view.result.current.setValues({ ...view.result.current.values, sourceLink: TYPED_PAGE });
        });
        act(() => {
            view.result.current.answerRowStatement(fromPerson, 'change');
        });
        await settle();
        act(() => {
            view.port.park(view.port.lastSeq(), 403, { kind: 'recipeSourceLocked' });
        });
        await settle();
        await settle();
        const sent = view.port.submitted.length;

        expect(view.result.current.values.sourceLink).toBe(STORED_PAGE);
        expect(view.result.current.rowStated).toBeUndefined();

        typeTitle(view.result, 'Renamed soup');
        act(() => {
            view.result.current.checkpoint('sectionChange');
        });
        await settle();

        const next = JSON.stringify(view.port.submitted.slice(sent));

        expect(next).not.toContain('statement');
        expect(next).not.toContain(TYPED_PAGE);
    });

    it('"I wrote this" in the change sheet leaves a Public draft Public: only a Private answer moves it', () => {
        const stored = makeRecipeDetail({
            id: 'rec_1',
            status: RecipeStatus.PUBLISHED,
            firstPublishedAt: '2026-11-01T00:00:00.000Z',
            visibility: RecipeVisibility.PUBLIC,
            statementKind: 'authored',
            sourceConfirmed: false,
        });
        const { result } = mount({ recipe: stored });

        act(() => {
            result.current.answerRowStatement(
                {
                    statement: { kind: 'authored', wording: { version: 'statementAuthored.v1', locale: 'en' } },
                    visibility: RecipeVisibility.PUBLIC,
                },
                'change',
            );
        });

        expect(result.current.values.visibility).toBe(RecipeVisibility.PUBLIC);
    });

    it('⛔ editing the Source link after a refusal clears the stale notice, and editing the title does not', async () => {
        const stored = makeRecipeDetail({ id: 'rec_1', currentVersion: 3, status: RecipeStatus.DRAFT });
        const view = mount({ recipe: stored });
        view.rereadRecipe.mockResolvedValue(stored);

        typeTitle(view.result, 'Renamed soup');
        act(() => {
            view.result.current.publish('');
        });
        await settle();
        act(() => {
            view.port.park(view.port.lastSeq(), 403, { kind: 'recipeSourceLocked' });
        });
        await settle();
        await settle();
        expect(view.result.current.sourceLockRefused).toBe(true);

        typeTitle(view.result, 'Renamed again');

        expect(view.result.current.sourceLockRefused).toBe(true);

        act(() => {
            view.result.current.dispatch({ kind: 'setSourceLink', link: TYPED_PAGE });
        });

        expect(view.result.current.sourceLockRefused).toBe(false);
    });

    it('a second refusal of the same write is counted again, so it is spoken again', async () => {
        const stored = makeRecipeDetail({ id: 'rec_1', currentVersion: 3, status: RecipeStatus.DRAFT });
        const view = mount({ recipe: stored });
        view.rereadRecipe.mockResolvedValue(stored);

        for (const expected of [1, 2]) {
            typeTitle(view.result, `Renamed soup ${String(expected)}`);
            act(() => {
                view.result.current.publish('');
            });
            await settle();
            act(() => {
                view.port.park(view.port.lastSeq(), 403, { kind: 'recipeSourceLocked' });
            });
            await settle();
            await settle();

            expect(view.result.current.sourceLockRefusals).toBe(expected);
        }
    });
});

/** qse #488 round 4, findings 1 and 2: the side effects of a row answer and of a refusal, each pinned against its mutant. */
describe('the Source row answer and the refusal clear what they should and no more (qse #488 round 4)', () => {
    const WEB_PAGE = 'https://x.example/r';
    const bookRow = {
        statement: {
            kind: 'book',
            citation: 'Salt Fat Acid Heat',
            wording: { version: 'statementBook.v2', locale: 'en' },
        },
        visibility: RecipeVisibility.PRIVATE,
    } as const;
    const webRow = {
        statement: {
            kind: 'public_web',
            citation: WEB_PAGE,
            wording: { version: 'statementPublicWeb.v1', locale: 'en' },
        },
        visibility: RecipeVisibility.PRIVATE,
    } as const;
    const fromPerson = {
        statement: { kind: 'fromPerson', wording: { version: 'statementFromPerson.v2', locale: 'en' } },
        visibility: RecipeVisibility.PRIVATE,
    } as const;

    it('⛔ a row answer that nothing refused leaves the lock notice off, and an answer after a refusal turns it off', async () => {
        const stored = storedFromPage();
        const view = mount({ recipe: stored });
        view.rereadRecipe.mockResolvedValue(stored);

        act(() => {
            view.result.current.answerRowStatement(bookRow, 'firstAnswer');
        });

        expect(view.result.current.sourceLockRefused).toBe(false);

        await settle();
        act(() => {
            view.port.park(view.port.lastSeq(), 403, { kind: 'recipeSourceLocked' });
        });
        await settle();
        await settle();

        expect(view.result.current.sourceLockRefused).toBe(true);

        act(() => {
            view.result.current.answerRowStatement(bookRow, 'firstAnswer');
        });

        expect(view.result.current.sourceLockRefused).toBe(false);
    });

    it('⛔ a web page given in the change sheet becomes the Source link and replaces the row answer before it', () => {
        const { result } = mount();

        act(() => {
            result.current.answerRowStatement(bookRow, 'firstAnswer');
        });

        expect(result.current.rowStated?.statement).toEqual(bookRow.statement);

        act(() => {
            result.current.answerRowStatement(webRow, 'change');
        });

        expect(result.current.values.sourceLink).toBe(WEB_PAGE);
        expect(result.current.rowStated).toBeUndefined();
    });

    it('⛔ a plain 403 on a write that carried a row answer is not resent with that answer', async () => {
        const stored = storedFromPage();
        const view = mount({ recipe: stored });

        act(() => {
            view.result.current.answerRowStatement(fromPerson, 'change');
        });
        await settle();

        expect(JSON.stringify(view.port.submitted)).toContain('fromPerson');

        const sent = view.port.submitted.length;

        act(() => {
            view.port.park(view.port.lastSeq(), 403);
        });
        await settle();
        typeTitle(view.result, 'Renamed soup');
        act(() => {
            view.result.current.retry();
        });
        await settle();
        await settle();

        expect(view.port.submitted.length).toBeGreaterThan(sent);
        expect(JSON.stringify(view.port.submitted.slice(sent))).not.toContain('fromPerson');
    });

    it('⛔ a refusal forgets the row answer at once, while the re-read of the recipe is still on its way', async () => {
        const view = mount({ recipe: storedFromPage() });
        view.rereadRecipe.mockReturnValue(new Promise(() => undefined));

        act(() => {
            view.result.current.answerRowStatement(fromPerson, 'change');
        });
        await settle();

        expect(view.result.current.rowStated).toBeDefined();

        act(() => {
            view.port.park(view.port.lastSeq(), 403, { kind: 'recipeSourceLocked' });
        });
        await settle();

        expect(view.rereadRecipe).toHaveBeenCalled();
        expect(view.result.current.rowStated).toBeUndefined();
    });

    it('⛔ a refusal forgets the Publish sheet’s paid-site answer at once, while the re-read is still on its way', async () => {
        const stored = makeRecipeDetail({ id: 'rec_1', currentVersion: 3, status: RecipeStatus.DRAFT });
        const view = mount({ recipe: stored });
        view.rereadRecipe.mockReturnValue(new Promise(() => undefined));
        const paid = {
            statement: {
                kind: 'paid_site',
                citation: 'Sam’s Subscription Kitchen',
                wording: { version: 'statementPaidSite.v1', locale: 'en' },
            },
            visibility: RecipeVisibility.PRIVATE,
        } as const;

        act(() => {
            view.result.current.setValues({
                ...complete(),
                visibility: RecipeVisibility.PUBLIC,
                pasted: true,
            });
        });
        act(() => {
            view.result.current.publish('');
        });
        act(() => {
            view.result.current.answerStatement(paid);
        });

        expect(view.result.current.rowStated?.statement).toEqual(paid.statement);

        await settle();

        act(() => {
            view.port.park(view.port.lastSeq(), 403, { kind: 'recipeSourceLocked' });
        });
        await settle();

        expect(view.rereadRecipe).toHaveBeenCalled();
        expect(view.result.current.rowStated).toBeUndefined();
    });

    it.each([
        ['a stored web page with no address', { sourceKind: 'public_web', sourceUrl: undefined }],
        [
            'a stored book',
            { sourceKind: 'book', sourceAttribution: 'Joy of Cooking', sourceUrl: 'https://old.example/' },
        ],
    ] as const)(
        '⛔ a refusal over %s leaves no Source link, not the typed one nor a stale one',
        async (_name, over) => {
            const stored = makeRecipeDetail({ ...storedFromPage(), ...over });
            const view = mount({ recipe: stored });
            view.rereadRecipe.mockResolvedValue(stored);

            act(() => {
                view.result.current.setValues({ ...view.result.current.values, sourceLink: 'https://x.example/typed' });
            });
            act(() => {
                view.result.current.answerRowStatement(fromPerson, 'change');
            });
            await settle();
            act(() => {
                view.port.park(view.port.lastSeq(), 403, { kind: 'recipeSourceLocked' });
            });
            await settle();

            expect(view.result.current.values.sourceLink ?? '').toBe('');
        },
    );

    it('⛔ an edit that is not to the Source link leaves the lock notice up', async () => {
        const stored = makeRecipeDetail({ id: 'rec_1', currentVersion: 3, status: RecipeStatus.DRAFT });
        const view = mount({ recipe: stored });
        view.rereadRecipe.mockResolvedValue(stored);

        typeTitle(view.result, 'Renamed soup');
        act(() => {
            view.result.current.publish('');
        });
        await settle();
        act(() => {
            view.port.park(view.port.lastSeq(), 403, { kind: 'recipeSourceLocked' });
        });
        await settle();
        await settle();
        expect(view.result.current.sourceLockRefused).toBe(true);

        act(() => {
            view.result.current.dispatch({ kind: 'addStep' });
        });

        expect(view.result.current.sourceLockRefused).toBe(true);
    });
});
