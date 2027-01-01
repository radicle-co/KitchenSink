/**
 * The erasure flow's state machine, once for both apps (it was written twice, line for line, in web's
 * `AccountEraseForm` and mobile's `AccountDangerZone`): the typed phrase, the donate election, the confirm that runs the
 * recipes -> account -> exit sequence, and which failure the dialog owns.
 *
 * The property that matters most is the SPLIT of failures: a failed recipe or account step is the dialog's own
 * error line (the erasure is not finished, retrying is right), while a failed EXIT means the erasure WAS accepted, so it must
 * NOT read as that error (retrying would be a lie). The surface's control reads it from the attempts.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { RecipeStatus, RecipeVisibility } from '@kitchensink/recipe-core';

import type { ErasureSteps } from '../../erasureSequence.js';
import { useAccountEraseFlow } from '../useAccountEraseFlow.js';
import { accountDangerMessages } from '../messages.js';

/** One client for one rendered flow: the flow reads its attempts from it across renders. */
function makeWrapper() {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });

    return ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
}

const recipe = (
    id: string,
    over: { visibility?: RecipeVisibility; status?: RecipeStatus; holdsPrivateFood?: boolean } = {},
) => ({
    id,
    ...(over.holdsPrivateFood === undefined ? {} : { holdsPrivateFood: over.holdsPrivateFood }),
    title: `Recipe ${id}`,
    visibility: over.visibility ?? RecipeVisibility.PRIVATE,
    status: over.status ?? RecipeStatus.PUBLISHED,
});

type FlowRecipes = Parameters<typeof useAccountEraseFlow>[0]['recipes'];

const complete = (recipes: Extract<FlowRecipes, { state: 'complete' }>['recipes']): FlowRecipes => ({
    state: 'complete',
    recipes,
});

const PHRASE = 'ERASE MY DATA';

function setup(over: { steps?: Partial<ErasureSteps>; recipes?: FlowRecipes } = {}) {
    const steps: ErasureSteps = {
        eraseRecipes: vi.fn(() => Promise.resolve(undefined)),
        eraseAccount: vi.fn(() => Promise.resolve(undefined)),
        leave: vi.fn(() => Promise.resolve(undefined)),
        recipesAlreadyErased: () => false,
        ...over.steps,
    };
    const onCancel = vi.fn();
    let read = over.recipes ?? complete([recipe('a'), recipe('b', { visibility: RecipeVisibility.PUBLIC })]);
    const view = renderHook(() => useAccountEraseFlow({ cook: 'user_A', recipes: read, steps, onCancel }), {
        wrapper: makeWrapper(),
    });

    /** The app's read moves on. */
    const reads = (next: FlowRecipes): void => {
        read = next;
        view.rerender();
    };

    return { ...view, steps, onCancel, reads };
}

describe('useAccountEraseFlow', () => {
    it('⛔ splits owner-only recipes: those holding a private food are listed as deleted, never offered to keep', () => {
        const { result } = setup({ recipes: complete([recipe('a'), recipe('b', { holdsPrivateFood: true })]) });

        expect(result.current.choice.election).toEqual({
            state: 'complete',
            offered: [{ id: 'a', title: 'Recipe a' }],
            deleted: [{ reason: 'privateFood', recipes: [{ id: 'b', title: 'Recipe b' }] }],
        });
    });

    it('is an open dialog offering only the donation-eligible recipes, as id and title', () => {
        const { result } = setup();

        expect(result.current.open).toBe(true);
        expect(result.current.choice.election).toEqual({
            state: 'complete',
            offered: [{ id: 'a', title: 'Recipe a' }],
            deleted: [],
        });
    });

    it.each<FlowRecipes>([{ state: 'loading', loaded: 100, total: 300 }, { state: 'failed' }])(
        'passes the $state read through',
        (read) => {
            const { result } = setup({ recipes: read });

            expect(result.current.choice.election).toEqual(read);
        },
    );

    it('cannot confirm while the recipes load, whatever is typed, and says that it waits', () => {
        const { result, steps } = setup({ recipes: { state: 'loading', loaded: 0 } });

        expect(result.current.waitLine).toBeUndefined();
        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        act(() => {
            result.current.confirm.onPress();
        });

        expect(result.current.confirm.disabled).toBe(true);
        expect(result.current.waitLine).toBe('You can erase your data once your recipes have loaded.');
        expect(steps.eraseRecipes).not.toHaveBeenCalled();
    });

    it('sends nothing when confirm is called with a wrong phrase', () => {
        const { result, steps } = setup();

        act(() => {
            result.current.onPhraseChange('ERASE');
        });
        // Before any press: a press that got through would disable the action on its own.
        expect(result.current.confirm.disabled).toBe(true);
        act(() => {
            result.current.confirm.onPress();
        });

        expect(result.current.confirm.disabled).toBe(true);
        expect(steps.eraseRecipes).not.toHaveBeenCalled();
    });

    it('sends nothing while a lost list is awaited, and sends the ticks once it is whole', async () => {
        const { result, reads, steps } = setup();

        act(() => {
            result.current.choice.onToggleRecipe('a');
        });
        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        reads({ state: 'loading', loaded: 1 });
        act(() => {
            result.current.confirm.onPress();
        });

        expect(steps.eraseRecipes).not.toHaveBeenCalled();
        reads(complete([recipe('a')]));
        act(() => {
            result.current.confirm.onPress();
        });

        await waitFor(() => {
            expect(steps.eraseRecipes).toHaveBeenLastCalledWith({
                confirmationPhrase: PHRASE,
                publishRecipeIds: ['a'],
            });
        });
    });

    it('sends only ticked recipes that are still offered', async () => {
        const { result, reads, steps } = setup();

        act(() => {
            result.current.choice.onToggleRecipe('a');
        });
        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        reads(complete([recipe('a', { holdsPrivateFood: true })]));
        act(() => {
            result.current.confirm.onPress();
        });

        await waitFor(() => {
            expect(steps.eraseRecipes).toHaveBeenCalledWith({ confirmationPhrase: PHRASE, publishRecipeIds: [] });
        });
    });

    it('sends no ticked recipe that the service now says cannot stay public, and does not offer it', async () => {
        const { result, reads, steps } = setup();

        act(() => {
            result.current.choice.onToggleRecipe('a');
        });
        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        reads(complete([{ ...recipe('a'), notKeepableReason: 'source' }]));
        expect(result.current.choice.election).toMatchObject({ offered: [], noneKeepable: true });
        act(() => {
            result.current.confirm.onPress();
        });

        await waitFor(() => {
            expect(steps.eraseRecipes).toHaveBeenCalledWith({ confirmationPhrase: PHRASE, publishRecipeIds: [] });
        });
    });

    const WARNING = 'Your recipes didn’t load. If you erase now, all your private recipes are deleted.';

    it.each(['complete', 'failed'] as const)('tells the cook once that a waited-for read ended %s', (end) => {
        const { result, reads } = setup({ recipes: { state: 'loading', loaded: 0 } });

        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        expect(result.current.announcement).toBe('');
        reads(end === 'complete' ? complete([]) : { state: 'failed' });

        // A failed read is not announced here: the warning at the button is its own spoken line.
        expect(result.current.announcement).toBe(end === 'complete' ? accountDangerMessages.en.erase.recipesReady : '');
        expect(result.current.waitLine).toBe(end === 'complete' ? undefined : WARNING);
    });

    it('warns at the button when the list failed before the phrase was typed, and the button works', async () => {
        const { result, steps } = setup({ recipes: { state: 'failed' } });

        expect(result.current.waitLine).toBeUndefined();
        act(() => {
            result.current.onPhraseChange(PHRASE);
        });

        expect(result.current.waitLine).toBe(WARNING);
        expect(result.current.confirm.disabled).toBe(false);
        act(() => {
            result.current.confirm.onPress();
        });
        await waitFor(() => {
            expect(steps.eraseRecipes).toHaveBeenCalledWith({ confirmationPhrase: PHRASE, publishRecipeIds: [] });
        });
    });

    it('takes the waiting line’s place when the list fails, and goes with the phrase', () => {
        const { result, reads } = setup({ recipes: { state: 'loading', loaded: 0 } });

        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        reads({ state: 'failed' });
        expect(result.current.waitLine).toBe(WARNING);

        act(() => {
            result.current.onPhraseChange('ERASE MY DAT');
        });
        expect(result.current.waitLine).toBeUndefined();
    });

    it('keeps the warning while the first request runs, and after it is refused', async () => {
        let refuse = (): void => undefined;
        const eraseRecipes = vi.fn(
            () =>
                new Promise<undefined>((_resolve, reject) => {
                    refuse = () => {
                        reject(new Error('refused'));
                    };
                }),
        );
        const { result } = setup({ recipes: { state: 'failed' }, steps: { eraseRecipes } });

        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        act(() => {
            result.current.confirm.onPress();
        });
        await waitFor(() => {
            expect(result.current.confirm.busy).toBe(true);
        });
        expect(result.current.waitLine).toBe(WARNING);

        act(() => {
            refuse();
        });
        await waitFor(() => {
            expect(result.current.errorLine).toBe(accountDangerMessages.en.erase.error);
        });
        expect(result.current.waitLine).toBe(WARNING);
    });

    it('does not warn once the recipe step was accepted, though its list had failed', async () => {
        const eraseAccount = vi.fn(() => Promise.reject(new Error('refused')));
        const { result } = setup({ recipes: { state: 'failed' }, steps: { eraseAccount } });

        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        act(() => {
            result.current.confirm.onPress();
        });
        await waitFor(() => {
            expect(result.current.errorLine).toBe(accountDangerMessages.en.erase.errorUnfinished);
        });

        expect(result.current.confirm.disabled).toBe(false);
        expect(result.current.waitLine).toBeUndefined();
    });

    it('says no end of a wait that was not showing', () => {
        const { result, reads } = setup({ recipes: { state: 'loading', loaded: 0 } });

        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        act(() => {
            result.current.onPhraseChange('ERASE');
        });
        reads(complete([]));

        expect(result.current.announcement).toBe('');
    });

    it('takes back the end of a wait while the phrase is wrong', () => {
        const { result, reads } = setup({ recipes: { state: 'loading', loaded: 0 } });

        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        reads(complete([]));
        act(() => {
            result.current.onPhraseChange('ERASE');
        });
        expect(result.current.announcement).toBe('');

        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        expect(result.current.announcement).toBe('Your recipes have loaded. You can erase your data now.');
    });

    it('does not wait, or say a wait ended, while an erase runs on a list that is read again', () => {
        const eraseRecipes = vi.fn(() => new Promise<undefined>(() => undefined));
        const { result, reads } = setup({ recipes: { state: 'failed' }, steps: { eraseRecipes } });

        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        act(() => {
            result.current.confirm.onPress();
        });
        act(() => {
            reads({ state: 'loading', loaded: 0 });
        });

        // The press was made without a list, so its warning stays; the new read does not put a wait there.
        expect(result.current.waitLine).toBe(WARNING);

        act(() => {
            reads(complete([recipe('a')]));
        });

        expect(result.current.announcement).toBe('');
    });

    it('forgets that it waited once the erase is pressed, also after the erase ends', async () => {
        const eraseRecipes = vi.fn(() => Promise.reject(new Error('refused')));
        const { result, reads } = setup({ recipes: { state: 'loading', loaded: 0 }, steps: { eraseRecipes } });

        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        act(() => {
            reads(complete([recipe('a')]));
        });
        expect(result.current.announcement).toBe('Your recipes have loaded. You can erase your data now.');

        act(() => {
            result.current.confirm.onPress();
        });
        await waitFor(() => {
            expect(result.current.errorLine).toBe(accountDangerMessages.en.erase.error);
        });

        expect(result.current.announcement).toBe('');
    });

    it('toggles a recipe in and out of the election', () => {
        const { result } = setup();

        act(() => {
            result.current.choice.onToggleRecipe('a');
        });
        expect(result.current.choice.selectedRecipeIds).toEqual(['a']);

        act(() => {
            result.current.choice.onToggleRecipe('a');
        });
        expect(result.current.choice.selectedRecipeIds).toEqual([]);
    });

    it('sends the typed phrase and the election to the recipe step, then the account step, then leaves', async () => {
        const { result, steps } = setup();

        act(() => {
            result.current.choice.onToggleRecipe('a');
        });
        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        act(() => {
            result.current.confirm.onPress();
        });

        await waitFor(() => expect(steps.leave).toHaveBeenCalledOnce());
        expect(steps.eraseRecipes).toHaveBeenCalledWith({ confirmationPhrase: PHRASE, publishRecipeIds: ['a'] });
        expect(steps.eraseAccount).toHaveBeenCalledOnce();
    });

    it('is submitting while the sequence runs, and stays so after the sign-out', async () => {
        let finish: () => void = () => undefined;
        const { result, steps } = setup({ steps: { leave: () => new Promise<void>((resolve) => (finish = resolve)) } });

        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        act(() => {
            result.current.confirm.onPress();
        });
        await waitFor(() => {
            expect(result.current.confirm.busy).toBe(true);
        });
        expect(result.current.confirm.disabled).toBe(true);
        act(() => {
            result.current.confirm.onPress();
        });

        await act(async () => {
            finish();
            await Promise.resolve();
        });
        // A success counts as running: the dialog never looks ready for another press while the session ends.
        expect(result.current.confirm.busy).toBe(true);
        expect(steps.eraseRecipes).toHaveBeenCalledOnce();
    });

    it.each([
        ['recipes', { eraseRecipes: vi.fn(async () => Promise.reject(new Error('down'))) }, 'error'],
        ['account', { eraseAccount: vi.fn(async () => Promise.reject(new Error('down'))) }, 'errorUnfinished'],
    ] as const)('says a failed %s step as its error line', async (_step, steps, line) => {
        const { result } = setup({ steps });

        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        act(() => {
            result.current.confirm.onPress();
        });

        await waitFor(() => {
            expect(result.current.errorLine).toBe(accountDangerMessages.en.erase[line]);
        });
    });

    it('does NOT say the error line for a failed EXIT: the erasure was accepted', async () => {
        const leave = vi.fn(async () => Promise.reject(new Error('stuck')));
        const { result } = setup({ steps: { leave } });

        act(() => {
            result.current.onPhraseChange(PHRASE);
        });
        act(() => {
            result.current.confirm.onPress();
        });

        await waitFor(() => {
            expect(leave).toHaveBeenCalledOnce();
        });
        await waitFor(() => {
            expect(result.current.confirm.busy).toBe(false);
        });
        expect(result.current.errorLine).toBeUndefined();
    });

    it('cancels through the caller', () => {
        const { result, onCancel } = setup();

        act(() => {
            result.current.cancel.onPress();
        });

        expect(onCancel).toHaveBeenCalledOnce();
    });
});
