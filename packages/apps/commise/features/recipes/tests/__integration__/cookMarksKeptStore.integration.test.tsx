// @vitest-environment jsdom
/**
 * Integration: the cook-marks and serving-count bindings over the REAL kept store, its real serialization and a jsdom
 * `localStorage`, read back by a second store (a reload). The hooks' own tests use an in-memory store, so only this one
 * can see that what a hook dispatches is written, parses again, and arrives in order through the store's queue.
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useCookMarks } from '../../src/detail/useCookMarks.js';
import { useServingScale } from '../../src/detail/useServingScale.js';
import { KeptSessionContext } from '../../src/session/kept/KeptSessionContext.js';
import { createKeptSessionStore, type KeptSessionStore } from '../../src/session/kept/keptSessionStore.js';

const LINES = ['flour', 'butter', 'salt'].map((displayText) => ({
    ingredientId: `ing_${displayText}`,
    quantity: { kind: 'exact', value: 2 } as const,
    unit: 'tbsp',
    displayText,
}));
const STEPS = [
    { stepNumber: 1, instruction: 'Melt the butter.' },
    { stepNumber: 2, instruction: 'Fold in the flour.' },
];

afterEach(() => {
    cleanup();
    localStorage.clear();
});

/** A store over `localStorage` with a serial lock, as a fresh tab makes it. */
async function openStore(): Promise<KeptSessionStore> {
    let queue: Promise<unknown> = Promise.resolve();
    const store = createKeptSessionStore({
        port: {
            joinPresence: () => Promise.resolve({ heldElsewhere: false, leave: () => undefined }),
            read: (key) => Promise.resolve(localStorage.getItem(key)),
            write: (key, value) => {
                localStorage.setItem(key, value);

                return Promise.resolve({ ok: true });
            },
            remove: (key) => {
                localStorage.removeItem(key);

                return Promise.resolve();
            },
            keys: (prefix) => Promise.resolve(Object.keys(localStorage).filter((key) => key.startsWith(prefix))),
        },
        exclusiveOf:
            () =>
            <T,>(_name: string, work: () => Promise<T>): Promise<T> => {
                const next = queue.then(work);
                queue = next.catch(() => undefined);

                return next;
            },
        now: () => new Date().toISOString(),
        report: vi.fn(),
        warn: vi.fn(),
    });

    await store.scope('user_a');

    return store;
}

function renderMarks(kept: KeptSessionStore) {
    return renderHook(() => ({ marks: useCookMarks('rec_1', LINES, STEPS), scale: useServingScale('rec_1', 4) }), {
        wrapper: ({ children }: { readonly children: ReactNode }) => (
            <KeptSessionContext.Provider value={kept}>{children}</KeptSessionContext.Provider>
        ),
    });
}

describe('cook marks and servings over the real kept store', () => {
    it('a tick, a step and a serving count are there after a reload', async () => {
        const first = renderMarks(await openStore());

        act(() => {
            first.result.current.marks.toggleLine(1);
        });
        act(() => {
            first.result.current.marks.toggleStep(2);
        });
        act(() => {
            first.result.current.scale.setServings(6);
        });
        await waitFor(() => {
            expect(first.result.current.scale.servings).toBe(6);
        });
        first.unmount();

        const reloaded = renderMarks(await openStore());

        expect([...reloaded.result.current.marks.checkedLines]).toEqual([1]);
        expect(reloaded.result.current.marks.currentStep).toBe(2);
        expect(reloaded.result.current.scale.servings).toBe(6);
    });

    it('Clear ticks then Undo, with a new tick between, leaves all of them and the step', async () => {
        const view = renderMarks(await openStore());

        act(() => {
            view.result.current.marks.toggleStep(2);
        });
        act(() => {
            view.result.current.marks.toggleLine(0);
        });
        act(() => {
            view.result.current.marks.toggleLine(1);
        });
        await waitFor(() => {
            expect(view.result.current.marks.checkedLines.size).toBe(2);
        });
        const cleared = [...view.result.current.marks.checkedLines];

        act(() => {
            view.result.current.marks.clearIngredientTicks();
        });
        await waitFor(() => {
            expect(view.result.current.marks.checkedLines.size).toBe(0);
        });
        expect(view.result.current.marks.currentStep).toBe(2);

        act(() => {
            view.result.current.marks.toggleLine(2);
        });
        act(() => {
            view.result.current.marks.restoreIngredientTicks(cleared);
        });
        await waitFor(() => {
            expect([...view.result.current.marks.checkedLines].sort((a, b) => a - b)).toEqual([0, 1, 2]);
        });
        view.unmount();

        const reloaded = renderMarks(await openStore());

        expect([...reloaded.result.current.marks.checkedLines].sort((a, b) => a - b)).toEqual([0, 1, 2]);
        expect(reloaded.result.current.marks.currentStep).toBe(2);
    });

    it('Clear checks removes the ticks and the step, and keeps the serving count, after a reload', async () => {
        const view = renderMarks(await openStore());

        act(() => {
            view.result.current.marks.toggleLine(1);
        });
        act(() => {
            view.result.current.marks.toggleStep(2);
        });
        act(() => {
            view.result.current.scale.setServings(6);
        });
        await waitFor(() => {
            expect(view.result.current.scale.servings).toBe(6);
        });

        act(() => {
            view.result.current.marks.clear();
        });
        await waitFor(() => {
            expect(view.result.current.marks.hasMarks).toBe(false);
        });
        view.unmount();

        const reloaded = renderMarks(await openStore());

        expect(reloaded.result.current.marks.checkedLines.size).toBe(0);
        expect(reloaded.result.current.marks.currentStep).toBeUndefined();
        expect(reloaded.result.current.scale.servings).toBe(6);
    });
});
