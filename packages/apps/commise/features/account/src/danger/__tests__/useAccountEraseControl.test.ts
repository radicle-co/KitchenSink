/**
 * The erase row's surface state, once for both apps: closed or open, and how often the page has to say that the
 * sign-out failed. Both come from this cook's erasure attempts, so the rows run the real sequence on a real client:
 * a failed sign-out must close the dialog and show the message also when the dialog that pressed is gone.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { useErasureSequence, type ErasureStep } from '../../erasureSequence.js';
import { useAccountEraseControl } from '../useAccountEraseControl.js';

/** The control of `cook`, beside a way to run one try of that cook's erasure that fails at `step`. */
function setup() {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const wrapper = ({ children }: { readonly children: ReactNode }) =>
        createElement(QueryClientProvider, { client }, children);
    let failAt: ErasureStep = 'exit';
    const step = (name: ErasureStep) => () => (name === failAt ? Promise.reject(new Error('down')) : Promise.resolve());
    const steps = {
        eraseRecipes: step('recipes'),
        eraseAccount: step('account'),
        leave: step('exit'),
        recipesAlreadyErased: () => false,
    };
    const first: { cook: string | undefined } = { cook: 'user_A' };
    const view = renderHook(
        ({ cook }) => ({
            control: useAccountEraseControl(cook),
            sequence: useErasureSequence(steps, cook ?? 'nobody'),
        }),
        { wrapper, initialProps: first },
    );

    const tryFailingAt = async (next: ErasureStep): Promise<void> => {
        failAt = next;
        await act(async () => {
            await expect(
                view.result.current.sequence.mutateAsync({
                    confirmationPhrase: 'ERASE MY DATA',
                    publishRecipeIds: [],
                    shown: { state: 'failed' },
                }),
            ).rejects.toThrow();
        });
    };

    return { ...view, control: () => view.result.current.control, tryFailingAt };
}

describe('useAccountEraseControl', () => {
    it('starts closed with no exit failure', () => {
        const { control } = setup();

        expect(control().open).toBe(false);
        expect(control().exitFailures).toBe(0);
    });

    it('opens and closes the dialog', () => {
        const { control } = setup();

        act(() => {
            control().openDialog();
        });
        expect(control().open).toBe(true);

        act(() => {
            control().closeDialog();
        });
        expect(control().open).toBe(false);
    });

    it('keeps the dialog open over a failure before the sign-out', async () => {
        const { control, tryFailingAt } = setup();
        act(() => {
            control().openDialog();
        });

        await tryFailingAt('account');

        expect(control().open).toBe(true);
        expect(control().exitFailures).toBe(0);
    });

    it('closes the dialog when the sign-out fails, and counts each failure from then on', async () => {
        const { control, tryFailingAt } = setup();
        act(() => {
            control().openDialog();
        });

        await tryFailingAt('exit');
        await waitFor(() => {
            expect(control().exitFailures).toBe(1);
        });
        expect(control().open).toBe(false);

        act(() => {
            control().openDialog();
        });
        expect(control().open).toBe(true);
        await tryFailingAt('recipes');
        await waitFor(() => {
            expect(control().exitFailures).toBe(2);
        });
        expect(control().open).toBe(false);
    });

    it.each([
        ['another cook', ['user_B']],
        ['nobody, then the same cook', [undefined, 'user_A']],
    ] as const)('starts anew, closed, for %s', (_name, cooks) => {
        const { control, rerender } = setup();
        act(() => {
            control().openDialog();
        });

        for (const cook of cooks) {
            rerender({ cook });
            expect(control().open).toBe(false);
        }
    });
});
