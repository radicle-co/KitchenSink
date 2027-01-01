import { act, cleanup, renderHook } from '@testing-library/react';
import type { FC, ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TICK } from '../../../detail/__fixtures__/tickKeys.js';
import { makeFakeLocks, makeFakePort } from '../__fixtures__/fakeKeptPort.js';
import { KeptSessionContext, useKeptSession } from '../KeptSessionContext.js';
import { createKeptSessionStore } from '../keptSessionStore.js';

afterEach(cleanup);

function setup() {
    const locks = makeFakeLocks();
    const kept = createKeptSessionStore({
        port: makeFakePort({}).port,
        exclusiveOf: () => locks,
        now: () => '2026-01-01T00:00:00.000Z',
        report: vi.fn(),
        warn: vi.fn(),
    });
    const wrapper: FC<{ children: ReactNode }> = ({ children }) => (
        <KeptSessionContext.Provider value={kept}>{children}</KeptSessionContext.Provider>
    );

    return { kept, wrapper };
}

describe('useKeptSession', () => {
    it('has no document while loading, the document once ready, and none again once signed out', async () => {
        const { kept, wrapper } = setup();
        const { result } = renderHook(() => useKeptSession(), { wrapper });

        expect(result.current.kept).toBe(kept);
        expect(result.current.doc).toBeUndefined();

        await act(() => kept.scope('A'));
        expect(result.current.doc?.entries).toEqual({});

        await act(async () => {
            await kept.dispatch({ type: 'tickPage', recipeId: 'r1', line: TICK.butter, ticked: true });
        });
        expect(result.current.doc?.entries['r1']?.ticks).toEqual([TICK.butter]);

        await act(() => kept.scope(null));
        expect(result.current.doc).toBeUndefined();
    });

    it('draws no record in a server render, even over a store that is ready', async () => {
        const { kept, wrapper: Wrapper } = setup();
        await act(() => kept.scope('A'));
        const Probe: FC = () => <>{useKeptSession().doc === undefined ? 'no record' : 'a record'}</>;

        const html = renderToString(
            <Wrapper>
                <Probe />
            </Wrapper>,
        );

        expect(html).toBe('no record');
    });

    it('throws with no provider, where no session would ever clear what was written', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        expect(() => renderHook(() => useKeptSession())).toThrow('RecipeServicesTree');
    });
});
