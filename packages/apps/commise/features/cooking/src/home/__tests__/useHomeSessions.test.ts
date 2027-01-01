import { makeCooking, rawKeptDocument, iso, T0, HOUR } from '@commise/features-recipes/testing/session';
import { KEPT_KEY_PREFIX } from '@commise/features-recipes/session';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeKeptSession } from '../../__fixtures__/makeKeptSession.js';
import { settle } from '../../__fixtures__/settleKept.js';
import { useHomeSessions } from '../useHomeSessions.js';

const MINUTE = 60_000;

beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const touched = (msAgo: number) => makeCooking({ lastTouch: iso(T0 - msAgo) });

async function mountWith(entries: Record<string, ReturnType<typeof makeCooking>>) {
    const data = new Map([[`${KEPT_KEY_PREFIX}user_1`, rawKeptDocument({ entries })]]);
    const session = await makeKeptSession(data);
    const view = renderHook(({ visit }) => useHomeSessions(visit), {
        wrapper: session.wrapper,
        initialProps: { visit: 0 },
    });
    await settle();

    return { ...session, ...view };
}

const idsOf = (list: ReturnType<typeof useHomeSessions>) => list.sessions.map(({ recipeId }) => recipeId);

describe('useHomeSessions (plan 0006-r2, D3)', () => {
    it('draws the newest first, and keeps that order while the cook looks', async () => {
        const { kept, result } = await mountWith({ r1: touched(2 * MINUTE), r2: touched(MINUTE) });

        expect(idsOf(result.current)).toEqual(['r2', 'r1']);
        await settle(() => {
            void kept.dispatch({ type: 'setStep', recipeId: 'r1', step: { index: 1, digest: 's1:00000001' } });
        });

        expect(idsOf(result.current)).toEqual(['r2', 'r1']);
        expect(result.current.stripKey).toBe(0);
    });

    it('takes the new order on a new visit, and gives the strip a new key', async () => {
        const { kept, result, rerender } = await mountWith({ r1: touched(2 * MINUTE), r2: touched(MINUTE) });

        await settle(() => {
            void kept.dispatch({ type: 'setStep', recipeId: 'r1', step: { index: 1, digest: 's1:00000001' } });
        });
        rerender({ visit: 1 });
        await settle();

        expect(idsOf(result.current)).toEqual(['r1', 'r2']);
        expect(result.current.stripKey).toBe(1);
    });

    it('keeps the key on a new visit with the same order', async () => {
        const { result, rerender } = await mountWith({ r1: touched(2 * MINUTE), r2: touched(MINUTE) });

        rerender({ visit: 1 });
        await settle();

        expect(result.current.stripKey).toBe(0);
    });

    it('keeps the key and the places after an End in the middle and its Undo', async () => {
        const { kept, result } = await mountWith({
            r1: touched(3 * MINUTE),
            r2: touched(2 * MINUTE),
            r3: touched(MINUTE),
        });
        let ended: Awaited<ReturnType<typeof kept.dispatch>> | undefined;

        await settle(() => {
            void kept.dispatch({ type: 'endSession', recipeId: 'r2' }).then((outcome) => {
                ended = outcome;
            });
        });

        expect(idsOf(result.current)).toEqual(['r3', 'r1']);

        await settle(() => {
            if (ended?.kind === 'applied' && ended.ended !== undefined) {
                void kept.dispatch({ type: 'restoreSession', snapshot: ended.ended, limit: 1 });
            }
        });

        expect(idsOf(result.current)).toEqual(['r3', 'r2', 'r1']);
        expect(result.current.stripKey).toBe(0);
    });

    it('drops a dish within a minute of its end, also after the clock jumped 25 hours', async () => {
        const { result } = await mountWith({ r1: touched(0) });

        await act(async () => {
            vi.setSystemTime(T0 + 25 * HOUR);
            await vi.advanceTimersByTimeAsync(MINUTE);
        });

        expect(idsOf(result.current)).toEqual([]);
    });

    it('draws nothing again while no shown fact changes (D2)', async () => {
        const { result } = await mountWith({ r1: touched(MINUTE) });
        const before = result.current.nowMs;

        await act(async () => {
            await vi.advanceTimersByTimeAsync(5 * MINUTE);
        });

        expect(result.current.nowMs).toBe(before);
    });
});
