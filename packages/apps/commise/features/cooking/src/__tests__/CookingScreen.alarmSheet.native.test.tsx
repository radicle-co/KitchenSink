/**
 * The cursor after the phone alarm closes while the Ingredients sheet is open under it (designer D111): it goes to the
 * sheet's own title, never to the dock behind the sheet. Mutation lens: a rule that ignores the open sheet moves the
 * cursor to the dock's row or the forward control, and a rule that runs only for Stop leaves + time unhandled.
 */
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { render } from '@commise/ui/testing/tamagui';

import { settle } from '../__fixtures__/settleKept.js';
import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.native.js';
import { makeRecipeIngredientView } from '../__fixtures__/makeRecipeIngredientView.js';
import { CookingScreen } from '../CookingScreen.native.js';

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: 390, height: 844, fontScale: 1 }),
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
    };
});

const MINUTE = 60_000;

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

/** A ring that starts under the open Ingredients sheet. Returns the store's disconnect. */
async function ringOverOpenSheet(): Promise<() => void> {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const { Wrapper, store } = makeCookingWrapper();
    const disconnect = store.connect();

    render(
        <CookingScreen
            read={{
                kind: 'ready',
                viewerIsOwner: true,
                recipe: makeCookingRecipe({
                    id: 'r1',
                    steps: [
                        { stepNumber: 1, instruction: 'Mix the flour.' },
                        { stepNumber: 2, instruction: 'Bake it.' },
                    ],
                    ingredients: [makeRecipeIngredientView({ ingredientId: 'ing_flour', name: 'flour' })],
                }),
            }}
            recipeId="r1"
            onLeave={vi.fn()}
            onEdit={vi.fn()}
            onHome={vi.fn()}
        />,
        { wrapper: Wrapper },
    );
    await settle();
    await settle();
    await settle(() => fireEvent.click(screen.getByRole('button', { name: 'Ingredients' })));
    act(() => {
        store.start({
            recipeId: 'r1',
            stepIndex: 1,
            stepDigest: 'd',
            label: undefined,
            origin: { kind: 'added' },
            durationMs: MINUTE,
        });
    });
    act(() => {
        vi.advanceTimersByTime(2 * MINUTE);
    });

    return disconnect;
}

describe('CookingScreen (native): the alarm closes over an open sheet', () => {
    it.each([/^Stop alarm/, /^\+ 5 min/, /^\+ 10 min/])(
        'moves the cursor to the sheet title when %s closes it',
        async (control) => {
            const disconnect = await ringOverOpenSheet();

            await settle(() => fireEvent.click(screen.getByRole('button', { name: control })));

            expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenLastCalledWith(
                screen.getByRole('heading', { name: /ingredient/iu, hidden: true }),
                'focus',
            );
            disconnect();
        },
    );

    it('sends no focus to the dock behind the sheet when + time closes the alarm over it', async () => {
        const disconnect = await ringOverOpenSheet();

        await settle(() => fireEvent.click(screen.getByRole('button', { name: /^\+ 5 min/u })));

        // The timer runs again, so a rule that ignored the open sheet would send the cursor to its Pause control.
        const pause = screen.getByRole('button', { name: /^Pause/u, hidden: true });

        expect(AccessibilityInfo.sendAccessibilityEvent).not.toHaveBeenCalledWith(pause, 'focus');
        disconnect();
    });

    it('sets the Ingredients sheet aside while the alarm is up, so iOS can present the alarm, and brings it back', async () => {
        const disconnect = await ringOverOpenSheet();

        // React Native shows one window at a time on iOS: the sheet's window is down while the alarm rings.
        expect(screen.queryByRole('heading', { name: /ingredient/iu, hidden: true })).toBeNull();
        expect(screen.getByRole('button', { name: /^Stop alarm/u })).toBeTruthy();

        await settle(() => fireEvent.click(screen.getByRole('button', { name: /^Stop alarm/u })));

        expect(screen.getByRole('heading', { name: /ingredient/iu, hidden: true })).toBeTruthy();
        disconnect();
    });
});
