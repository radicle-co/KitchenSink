import { KEPT_KEY_PREFIX, KeptSessionContext } from '@commise/features-recipes/session';
import { makeCooking, rawKeptDocument, iso, T0, HOUR } from '@commise/features-recipes/testing/session';
import { cleanup, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeKeptSession } from '../../__fixtures__/makeKeptSession.js';
import { makeKeptStore } from '../../__fixtures__/makeKeptStore.js';
import { settle } from '../../__fixtures__/settleKept.js';
import { useDishOpen } from '../useDishOpen.js';

describe('useDishOpen (D4)', () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: T0 });
    });

    afterEach(() => {
        cleanup();
        vi.useRealTimers();
    });

    const mount = async (lastTouch?: string) => {
        const entries: Record<string, ReturnType<typeof makeCooking>> = lastTouch === undefined
            ? {}
            : { r1: makeCooking({ lastTouch }) };
        const session = await makeKeptSession(new Map([[`${KEPT_KEY_PREFIX}user_1`, rawKeptDocument({ entries })]]));
        const view = renderHook(() => useDishOpen(), { wrapper: session.wrapper });
        await settle();

        return { ...session, ...view };
    };

    it('counts a record that is not read yet as open', () => {
        const { kept } = makeKeptStore();
        const wrapper = ({ children }: { readonly children: ReactNode }) =>
            createElement(KeptSessionContext.Provider, { value: kept }, children);

        expect(renderHook(() => useDishOpen(), { wrapper }).result.current).toBe(true);
    });

    it('is not open with no dish, nor with one that the clock ended', async () => {
        expect((await mount()).result.current).toBe(false);
        expect((await mount(iso(T0 - 25 * HOUR))).result.current).toBe(false);
    });

    it('closes when the last dish is ended', async () => {
        const { kept, result } = await mount(iso(T0));

        expect(result.current).toBe(true);
        await settle(() => {
            void kept.dispatch({ type: 'endSession', recipeId: 'r1' });
        });

        expect(result.current).toBe(false);
    });
});
