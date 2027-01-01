// @vitest-environment jsdom
/**
 * Tests for the serving-count binding over the kept session (0003 KTD10).
 *
 * The behaviours that matter, and that a naive `useState` implementation would fail: the count survives a remount (a
 * cook who doubles a recipe, opens a photo, and comes back must still be doubled), it is kept per recipe, it always
 * starts at the count the author created the recipe with, and it is never outside the range the scaling rules allow.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook as renderBare } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MAX_SCALED_SERVINGS, MIN_SCALED_SERVINGS } from '@kitchensink/recipe-core/scaling';

import { makeMemoryKeptStore } from '../../__fixtures__/cookMarks.js';
import { KeptSessionContext } from '../../session/kept/KeptSessionContext.js';
import { makeFakeLocks, makeFakePort } from '../../session/kept/__fixtures__/fakeKeptPort.js';
import { makeDoc, makePage } from '../../session/kept/__fixtures__/keptFixtures.js';
import { createKeptSessionStore, type KeptSessionStore } from '../../session/kept/keptSessionStore.js';
import { useServingScale } from '../useServingScale.js';

let kept: KeptSessionStore = makeMemoryKeptStore();

afterEach(() => {
    cleanup();
    kept = makeMemoryKeptStore();
});

const wrapper = ({ children }: { readonly children: ReactNode }) => (
    <KeptSessionContext.Provider value={kept}>{children}</KeptSessionContext.Provider>
);

const renderHook = <Result, Props>(hook: (props: Props) => Result, options?: { initialProps: Props }) =>
    renderBare(hook, { ...options, wrapper });

describe('useServingScale', () => {
    it('starts at the serving count the recipe was created with', () => {
        const { result } = renderHook(() => useServingScale('rec_1', 4));

        expect(result.current.servings).toBe(4);
    });

    it('adopts a chosen serving count', () => {
        const { result } = renderHook(() => useServingScale('rec_1', 4));

        act(() => result.current.setServings(8));

        expect(result.current.servings).toBe(8);
    });

    it('clamps whatever it is handed', () => {
        const { result } = renderHook(() => useServingScale('rec_1', 4));

        act(() => result.current.setServings(0));
        expect(result.current.servings).toBe(MIN_SCALED_SERVINGS);

        act(() => result.current.setServings(Number.NaN));
        expect(result.current.servings).toBe(MIN_SCALED_SERVINGS);
    });

    it('clamps to the range of the recipe as it is now (mutant: the range it mounted with)', () => {
        const view = renderHook(({ base }) => useServingScale('rec_1', base), { initialProps: { base: 4 } });

        view.rerender({ base: 150 });
        act(() => {
            view.result.current.setServings(140);
        });

        expect(view.result.current.servings).toBe(140);
    });

    it('keeps the chosen count across an unmount and remount of the same recipe', () => {
        const first = renderHook(() => useServingScale('rec_1', 4));
        act(() => first.result.current.setServings(12));
        first.unmount();

        const second = renderHook(() => useServingScale('rec_1', 4));

        // This is the whole reason the state is not `useState`: navigating away and back mid-cook must not
        // silently halve the batch the cook is already making.
        expect(second.result.current.servings).toBe(12);
    });

    it('opens another recipe at ITS author’s yield, not the previous recipe’s', () => {
        const { result } = renderHook(({ id, base }) => useServingScale(id, base), {
            initialProps: { id: 'rec_1', base: 4 },
        });

        act(() => result.current.setServings(12));

        const other = renderHook(() => useServingScale('rec_2', 2));
        expect(other.result.current.servings).toBe(2);
    });

    it('re-renders every subscriber when the count changes', () => {
        const a = renderHook(() => useServingScale('rec_1', 4));
        const b = renderHook(() => useServingScale('rec_1', 4));

        act(() => a.result.current.setServings(6));

        expect(b.result.current.servings).toBe(6);
    });

    it('writes only a usable count to the kept record (mutant: no clamp on write)', () => {
        const { result } = renderHook(() => useServingScale('rec_1', 4));

        // A stored 0 or NaN fails the record's parse, which drops the cook's whole record.
        const written = () => {
            const snapshot = kept.getSnapshot();

            return snapshot.status === 'ready' ? Object.values(snapshot.doc.entries).at(0)?.servings : undefined;
        };

        act(() => {
            result.current.setServings(10_000);
        });
        expect(written()).toBe(MAX_SCALED_SERVINGS);

        act(() => {
            result.current.setServings(0);
        });
        expect(written()).toBe(MIN_SCALED_SERVINGS);

        act(() => {
            result.current.setServings(Number.NaN);
        });
        expect(written()).toBe(MIN_SCALED_SERVINGS);
    });

    it('shows a count kept above the display cap only as far as the cap (mutant: no clamp on read)', () => {
        kept = makeMemoryKeptStore(makeDoc({ entries: { rec_1: makePage({ servings: 10_000 }) } }));

        const { result } = renderHook(() => useServingScale('rec_1', 4));

        expect(result.current.servings).toBe(MAX_SCALED_SERVINGS);
    });

    it('lets a recipe authored above the display cap keep its own yield', () => {
        const huge = MAX_SCALED_SERVINGS + 150;
        const { result } = renderHook(() => useServingScale('rec_big', huge));

        act(() => {
            result.current.setServings(huge);
        });

        expect(result.current.servings).toBe(huge);
    });

    /** A real store whose writes wait to be let through, one at a time. */
    async function makeHeldStore() {
        const fake = makeFakePort({});
        const held: (() => void)[] = [];
        const locks = makeFakeLocks();
        const store = createKeptSessionStore({
            port: {
                ...fake.port,
                write: async (key, value) => {
                    await new Promise<void>((resolve) => held.push(resolve));

                    return fake.port.write(key, value);
                },
            },
            exclusiveOf: () => locks,
            now: () => new Date().toISOString(),
            report: () => undefined,
            warn: () => undefined,
        });
        await store.scope('A');

        /** Lets the oldest waiting write through. */
        const letOne = async (): Promise<void> => {
            await act(async () => {
                await new Promise((resolve) => setTimeout(resolve, 0));
                held.shift()?.();
                await new Promise((resolve) => setTimeout(resolve, 0));
            });
        };

        return { store, data: fake.data, letOne };
    }

    it('two presses during one write add two, on screen and in storage (mutant: the count waits for the write)', async () => {
        const { store, data, letOne } = await makeHeldStore();
        kept = store;
        const { result } = renderHook(() => useServingScale('rec_1', 4));

        act(() => {
            result.current.setServings(result.current.servings + 1);
        });
        act(() => {
            result.current.setServings(result.current.servings + 1);
        });
        expect(result.current.servings).toBe(6);

        // The first answer must not put the screen back to 5.
        await letOne();
        expect(result.current.servings).toBe(6);

        await letOne();
        expect(result.current.servings).toBe(6);
        expect([...data.values()].join()).toContain('"servings":6');
    });
});
