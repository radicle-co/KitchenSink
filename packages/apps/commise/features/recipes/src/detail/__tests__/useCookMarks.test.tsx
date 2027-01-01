/**
 * `useCookMarks` (blueprint A13): the binding a detail screen reads its marks through, over the kept session (0003
 * KTD10). Marks belong to the store and the recipe, not to a screen, so two views of one recipe agree and a view that
 * unmounts and comes back finds them. The step mark is the session's own step once cooking has started. A screen mounted
 * with no store fails loudly rather than quietly keeping marks nobody can clear. That another cook's marks are removed is
 * the store's rule (`keptSessionStore.test.ts`).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import { stepDigestsOf, type IngredientLineDigestInput } from '@kitchensink/cooking-core';

import { makeMemoryKeptStore } from '../../__fixtures__/cookMarks.js';
import { KeptSessionContext } from '../../session/kept/KeptSessionContext.js';
import { makeCooking, makeDoc } from '../../session/kept/__fixtures__/keptFixtures.js';
import { makeFakeLocks, makeFakePort } from '../../session/kept/__fixtures__/fakeKeptPort.js';
import { keptKeyFor, serializeKeptDocument } from '../../session/kept/keptRecord.js';
import { createKeptSessionStore, type KeptSessionStore } from '../../session/kept/keptSessionStore.js';
import { useCookMarks } from '../useCookMarks.js';

afterEach(cleanup);

/** Two identical butter lines and a flour line: the shape that the binding id could not tell apart (#155). */
const line = (over: Partial<IngredientLineDigestInput> = {}): IngredientLineDigestInput => ({
    ingredientId: '01JINGREDIENT0000000000000A',
    quantity: { kind: 'exact', value: 2 },
    unit: 'tbsp',
    displayText: 'butter',
    ...over,
});
const FLOUR_ID = '01JINGREDIENT0000000000000B';
const LINES = [line(), line(), line({ ingredientId: FLOUR_ID, displayText: 'flour' })];
const STEPS = [1, 2, 3, 4].map((stepNumber) => ({
    stepNumber,
    instruction: `Stir for ${String(stepNumber)} minutes.`,
}));

function Probe({ recipeId, label }: { readonly recipeId: string; readonly label: string }) {
    const marks = useCookMarks(recipeId, LINES, STEPS);

    return (
        <p aria-label={label}>
            {[...marks.checkedLines].join(',')}|{marks.currentStep ?? '-'}|{marks.hasMarks ? 'set' : 'none'}
        </p>
    );
}

const wrapperFor =
    (kept: KeptSessionStore) =>
    ({ children }: { readonly children: ReactNode }) => (
        <KeptSessionContext.Provider value={kept}>{children}</KeptSessionContext.Provider>
    );

describe('useCookMarks', () => {
    it('toggles lines and the current step, and clears both', async () => {
        const { result } = renderHook(() => useCookMarks('rec_1', LINES, STEPS), {
            wrapper: wrapperFor(makeMemoryKeptStore()),
        });

        act(() => result.current.toggleLine(0));
        act(() => result.current.toggleStep(2));
        expect([...result.current.checkedLines]).toEqual([0]);
        expect(result.current.currentStep).toBe(2);
        expect(result.current.hasMarks).toBe(true);

        // The presses are answered before the clear, as between two taps.
        await act(() => Promise.resolve());

        act(() => result.current.clear());
        expect(result.current.checkedLines.size).toBe(0);
        expect(result.current.currentStep).toBeUndefined();
        expect(result.current.hasMarks).toBe(false);
    });

    it('a marked step with no line ticked still has marks, and unmarking clears them (mutant: no step)', () => {
        const { result } = renderHook(() => useCookMarks('rec_step_only', LINES, STEPS), {
            wrapper: wrapperFor(makeMemoryKeptStore()),
        });

        act(() => result.current.toggleStep(2));
        expect(result.current.checkedLines.size).toBe(0);
        expect(result.current.hasMarks).toBe(true);

        act(() => result.current.toggleStep(2));
        expect(result.current.hasMarks).toBe(false);
    });

    it('a tick whose line was edited is stale: nothing visible is ticked, so there is nothing to clear', () => {
        const { result, rerender } = renderHook(({ lines }) => useCookMarks('rec_stale', lines, STEPS), {
            initialProps: { lines: LINES },
            wrapper: wrapperFor(makeMemoryKeptStore()),
        });

        act(() => result.current.toggleLine(2));
        expect(result.current.hasMarks).toBe(true);

        rerender({ lines: [line(), line(), line({ ingredientId: FLOUR_ID, displayText: 'rye' })] });

        expect(result.current.checkedLines.size).toBe(0);
        expect(result.current.hasMarks).toBe(false);
    });

    it('two views of one recipe show one set of marks', () => {
        const kept = makeMemoryKeptStore();

        const Toggler = () => {
            const marks = useCookMarks('rec_1', LINES, STEPS);

            return (
                <button type="button" onClick={() => marks.toggleLine(0)}>
                    check
                </button>
            );
        };

        render(
            <KeptSessionContext.Provider value={kept}>
                <Toggler />
                <Probe recipeId="rec_1" label="second view" />
                <Probe recipeId="rec_2" label="other recipe" />
            </KeptSessionContext.Provider>,
        );

        act(() => screen.getByRole('button', { name: 'check' }).click());

        expect(screen.getByLabelText('second view').textContent).toBe('0|-|set');
        expect(screen.getByLabelText('other recipe').textContent).toBe('|-|none');
    });

    it('marks survive the view unmounting and coming back', () => {
        const kept = makeMemoryKeptStore();
        const first = renderHook(() => useCookMarks('rec_1', LINES, STEPS), { wrapper: wrapperFor(kept) });
        act(() => first.result.current.toggleStep(4));
        first.unmount();

        const second = renderHook(() => useCookMarks('rec_1', LINES, STEPS), { wrapper: wrapperFor(kept) });

        expect(second.result.current.currentStep).toBe(4);
    });

    it('fails loudly with no provider', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        expect(() => renderHook(() => useCookMarks('rec_1', LINES, STEPS))).toThrow(/RecipeServicesTree/u);
    });

    it('clearIngredientTicks drops the ticks and keeps the step; restoreIngredientTicks puts them back beside new ticks', async () => {
        const { result } = renderHook(() => useCookMarks('rec_1', LINES, STEPS), {
            wrapper: wrapperFor(makeMemoryKeptStore()),
        });

        act(() => result.current.toggleLine(0));
        act(() => result.current.toggleLine(2));
        act(() => result.current.toggleStep(3));
        const cleared = [...result.current.checkedLines];

        // The presses are answered before the clear, as between two taps.
        await act(() => Promise.resolve());

        act(() => result.current.clearIngredientTicks());
        expect(result.current.checkedLines.size).toBe(0);
        expect(result.current.currentStep).toBe(3);

        act(() => result.current.toggleLine(1));
        act(() => result.current.restoreIngredientTicks(cleared));
        expect([...result.current.checkedLines].sort()).toEqual([0, 1, 2]);
        expect(result.current.currentStep).toBe(3);
    });

    it('ticks ONE of two identical lines, and it survives an insert above (mutant: keying by ingredientId)', () => {
        const kept = makeMemoryKeptStore();
        const first = renderHook(({ lines }) => useCookMarks('rec_1', lines, STEPS), {
            initialProps: { lines: LINES },
            wrapper: wrapperFor(kept),
        });

        act(() => first.result.current.toggleLine(1));
        expect([...first.result.current.checkedLines]).toEqual([1]);

        const above = line({ ingredientId: '01JINGREDIENT0000000000000C', displayText: 'sugar' });
        first.rerender({ lines: [above, ...LINES] });

        expect([...first.result.current.checkedLines]).toEqual([2]);
    });

    it('a tick on an edited line drops, and the other lines keep theirs', () => {
        const kept = makeMemoryKeptStore();
        const first = renderHook(({ lines }) => useCookMarks('rec_1', lines, STEPS), {
            initialProps: { lines: LINES },
            wrapper: wrapperFor(kept),
        });

        act(() => first.result.current.toggleLine(2));
        act(() => first.result.current.toggleLine(0));
        first.rerender({
            lines: [
                LINES[0] ?? line(),
                LINES[1] ?? line(),
                line({ displayText: 'bread flour', ingredientId: '01JINGREDIENT0000000000000B' }),
            ],
        });

        expect([...first.result.current.checkedLines]).toEqual([0]);
    });

    it('an out-of-range position changes nothing and writes nothing (F2; mutant: no index guard)', () => {
        const kept = makeMemoryKeptStore();
        const dispatch = vi.spyOn(kept, 'dispatch');
        const { result } = renderHook(() => useCookMarks('rec_1', LINES, STEPS), { wrapper: wrapperFor(kept) });

        act(() => result.current.toggleLine(9));
        act(() => result.current.toggleLine(-1));
        act(() => result.current.restoreIngredientTicks([9]));
        act(() => {
            result.current.toggleStep(9);
        });

        expect(dispatch).not.toHaveBeenCalled();
        expect(result.current.checkedLines.size).toBe(0);
    });

    it("clear then restore gives the same positions back, through the snapshot's keys", async () => {
        const { result } = renderHook(() => useCookMarks('rec_1', LINES, STEPS), {
            wrapper: wrapperFor(makeMemoryKeptStore()),
        });

        act(() => result.current.toggleLine(0));
        // The press is answered first, or its asked tick would show whatever the clear and the restore did.
        await act(() => Promise.resolve());

        act(() => result.current.clearIngredientTicks());
        expect([...result.current.checkedLines]).toEqual([]);

        act(() => result.current.restoreIngredientTicks([0]));

        expect([...result.current.checkedLines]).toEqual([0]);
    });

    it('during a session the step mark is the session step: a tap moves it and Clear checks keeps it', async () => {
        const digest = stepDigestsOf(STEPS)[1] ?? '';
        const kept = makeMemoryKeptStore(makeDoc({ entries: { rec_1: makeCooking({ step: { index: 1, digest } }) } }));
        const { result } = renderHook(() => useCookMarks('rec_1', LINES, STEPS), { wrapper: wrapperFor(kept) });

        expect(result.current.currentStep).toBe(2);
        expect(result.current.hasMarks).toBe(false);

        act(() => {
            result.current.toggleStep(2);
        });
        expect(result.current.currentStep).toBe(2);

        act(() => {
            result.current.toggleStep(4);
        });
        act(() => {
            result.current.toggleLine(0);
        });
        // The presses are answered before the clear, as between two taps.
        await act(() => Promise.resolve());

        act(() => {
            result.current.clear();
        });
        expect(result.current.currentStep).toBe(4);
        expect(result.current.checkedLines.size).toBe(0);
    });

    it('the step mark follows its step when the owner inserts one above it', () => {
        const kept = makeMemoryKeptStore();
        const view = renderHook(({ steps }) => useCookMarks('rec_1', LINES, steps), {
            initialProps: { steps: STEPS },
            wrapper: wrapperFor(kept),
        });

        act(() => {
            view.result.current.toggleStep(2);
        });
        view.rerender({
            steps: [{ stepNumber: 1, instruction: 'Preheat.' }, ...STEPS].map((step, index) => ({
                ...step,
                stepNumber: index + 1,
            })),
        });

        expect(view.result.current.currentStep).toBe(3);
    });

    it('finds the marked step again when steps change under a mounted page (mutant: old step list)', async () => {
        const [a, b, x] = STEPS.map((step) => step.instruction);
        const numbered = (...words: readonly string[]) =>
            words.map((instruction, index) => ({ stepNumber: index + 1, instruction }));
        const view = renderHook(({ steps }) => useCookMarks('rec_1', LINES, steps), {
            initialProps: { steps: numbered(a, b) },
            wrapper: wrapperFor(makeMemoryKeptStore()),
        });

        act(() => {
            view.result.current.toggleStep(2);
        });
        await act(() => Promise.resolve());
        view.rerender({ steps: numbered(x, a, b) });

        expect(view.result.current.currentStep).toBe(3);
    });

    it('marks a step that appeared under a mounted page (mutant: the tap reads the old steps)', async () => {
        const kept = makeMemoryKeptStore();
        const view = renderHook(({ steps }) => useCookMarks('rec_1', LINES, steps), {
            initialProps: { steps: STEPS.slice(0, 2) },
            wrapper: wrapperFor(kept),
        });

        view.rerender({ steps: STEPS.slice(0, 3) });
        await act(async () => {
            view.result.current.toggleStep(3);
            await Promise.resolve();
        });

        const snapshot = kept.getSnapshot();
        expect(snapshot.status === 'ready' ? snapshot.doc.entries['rec_1'] : undefined).toMatchObject({
            pageStep: { index: 2, digest: stepDigestsOf(STEPS)[2] },
        });
    });

    it('restores the right line after one was inserted above (mutant: the old line keys)', async () => {
        const salt = line({ ingredientId: '01JINGREDIENT0000000000000C', displayText: 'salt' });
        const pepper = line({ ingredientId: '01JINGREDIENT0000000000000D', displayText: 'pepper' });
        const view = renderHook(({ lines }) => useCookMarks('rec_1', lines, STEPS), {
            initialProps: { lines: [salt, line()] },
            wrapper: wrapperFor(makeMemoryKeptStore()),
        });

        view.rerender({ lines: [pepper, salt, line()] });
        await act(async () => {
            view.result.current.restoreIngredientTicks([2]);
            await Promise.resolve();
        });

        expect([...view.result.current.checkedLines]).toEqual([2]);
    });

    it('names steps by their number when a blank step sits between them (two index spaces)', () => {
        const steps = [
            { stepNumber: 1, instruction: 'Melt the butter.' },
            { stepNumber: 2, instruction: '   ' },
            { stepNumber: 3, instruction: 'Fold in the flour.' },
        ];
        const kept = makeMemoryKeptStore();
        const { result } = renderHook(() => useCookMarks('rec_1', LINES, steps), { wrapper: wrapperFor(kept) });

        act(() => {
            result.current.toggleStep(3);
        });

        expect(result.current.currentStep).toBe(3);
        const snapshot = kept.getSnapshot();
        expect(snapshot.status === 'ready' && snapshot.doc.entries['rec_1']).toMatchObject({ pageStep: { index: 1 } });
    });

    it('Clear checks is one write (mutant: one command for the ticks and one for the step)', async () => {
        const kept = makeMemoryKeptStore();
        const { result } = renderHook(() => useCookMarks('rec_1', LINES, STEPS), { wrapper: wrapperFor(kept) });
        act(() => {
            result.current.toggleLine(0);
        });
        act(() => {
            result.current.toggleStep(2);
        });
        const dispatch = vi.spyOn(kept, 'dispatch');

        // The presses are answered before the clear, as between two taps.
        await act(() => Promise.resolve());

        act(() => {
            result.current.clear();
        });

        expect(dispatch).toHaveBeenCalledTimes(1);
        expect(result.current.hasMarks).toBe(false);
    });

    it('moves the session to a step tapped while the record loads (mutant: a tap while loading is dropped)', async () => {
        const entry = makeCooking({ step: { index: 0, digest: stepDigestsOf(STEPS)[0] ?? '' } });
        const fake = makeFakePort({
            [keptKeyFor('A')]: serializeKeptDocument(makeDoc({ entries: { rec_1: entry } })),
        });
        const locks = makeFakeLocks();
        const kept = createKeptSessionStore({
            port: fake.port,
            exclusiveOf: () => locks,
            now: () => new Date(entry.lastTouch).toISOString(),
            report: () => undefined,
            warn: () => undefined,
        });
        const { result } = renderHook(() => useCookMarks('rec_1', LINES, STEPS), { wrapper: wrapperFor(kept) });

        act(() => {
            result.current.toggleStep(2);
        });
        await act(async () => kept.scope('A'));

        await waitFor(() => {
            expect(result.current.currentStep).toBe(2);
        });
        expect(fake.data.get(keptKeyFor('A'))).toContain(stepDigestsOf(STEPS)[1]);
    });

    it('shows a tick before its write answers, and a second press unticks it (mutant: waits for storage)', () => {
        const kept = makeMemoryKeptStore();
        const dispatch = vi.spyOn(kept, 'dispatch').mockReturnValue(new Promise(() => undefined));
        const { result } = renderHook(() => useCookMarks('rec_1', LINES, STEPS), { wrapper: wrapperFor(kept) });

        act(() => {
            result.current.toggleLine(0);
        });
        expect([...result.current.checkedLines]).toEqual([0]);

        act(() => {
            result.current.toggleLine(0);
        });
        expect(result.current.checkedLines.size).toBe(0);
        expect(dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ ticked: false }));
    });

    /** A store holding line 0 ticked, whose later answers are held back: each press gets its own `answer`. */
    const heldAfterTick = async () => {
        const kept = makeMemoryKeptStore();
        const view = renderHook(({ id }) => useCookMarks(id, LINES, STEPS), {
            initialProps: { id: 'rec_1' },
            wrapper: wrapperFor(kept),
        });

        await act(async () => {
            view.result.current.toggleLine(0);
            await Promise.resolve();
        });
        const answers: (() => void)[] = [];
        vi.spyOn(kept, 'dispatch').mockImplementation(
            () =>
                new Promise((resolve) => {
                    answers.push(() => {
                        resolve({ kind: 'unchanged' });
                    });
                }),
        );

        return { view, answers };
    };

    it('keeps a line unticked through a clear that has not answered (mutant: the clear drops the asked ticks)', async () => {
        const { view } = await heldAfterTick();

        act(() => {
            view.result.current.toggleLine(0);
        });
        act(() => {
            view.result.current.clearIngredientTicks();
        });

        expect(view.result.current.checkedLines.size).toBe(0);
    });

    it('hides a stored tick at once, and an earlier answer drops no later press (mutant: dropped by line)', async () => {
        const { view, answers } = await heldAfterTick();
        const shown = () => [...view.result.current.checkedLines];

        const press = () => {
            act(() => {
                view.result.current.toggleLine(0);
            });
        };

        press();
        expect(shown()).toEqual([]);
        press();
        expect(shown()).toEqual([0]);
        press();
        expect(shown()).toEqual([]);

        await act(async () => {
            answers[0]?.();
            await Promise.resolve();
        });

        expect(shown()).toEqual([]);
    });

    it('shows a pending tick only on its own recipe (mutant: the recipe is ignored)', () => {
        const kept = makeMemoryKeptStore();
        vi.spyOn(kept, 'dispatch').mockReturnValue(new Promise(() => undefined));
        const view = renderHook(({ id }) => useCookMarks(id, LINES, STEPS), {
            initialProps: { id: 'rec_1' },
            wrapper: wrapperFor(kept),
        });

        act(() => {
            view.result.current.toggleLine(0);
        });
        view.rerender({ id: 'rec_2' });

        expect([...view.result.current.checkedLines]).toEqual([]);
    });
});
