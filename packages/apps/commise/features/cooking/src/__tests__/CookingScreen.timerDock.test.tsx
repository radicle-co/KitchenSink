import { RecipeStatus } from '@kitchensink/recipe-core';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { settle } from '../__fixtures__/settleKept.js';
import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.js';
import { COOKING_STEP_FOCUS_ID } from '../cookingFocusIds.js';
import { CookingScreen } from '../CookingScreen.js';
import { COOKING_FOOT_ID } from '../CookingFootInsets.js';
import { DONE_SETTLE_MS } from '../doneSettle.js';

/**
 * The timer dock on the web cooking screen: the offer under a step that has a length, the row it starts, the controls
 * that keep and move the cook's place, and what is left after Cancel and Stop. Real store, real snackbar, real copy.
 * Mutation lens: an offer that shows under a step with no length, a Start that does not move focus to Pause, a Cancel
 * that moves focus to Undo or leaves it on a gone control, and a ring that does not put Stop under the cook's focus
 * each fail a row here.
 */
const MINUTE = 60_000;
const STEPS = [
    { stepNumber: 1, instruction: 'Chop the onion.' },
    { stepNumber: 2, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
    { stepNumber: 3, instruction: 'Serve.' },
];

async function setup() {
    const { Wrapper, store } = makeCookingWrapper();
    const read = {
        kind: 'ready' as const,
        recipe: makeCookingRecipe({ id: 'r1', status: RecipeStatus.PUBLISHED, steps: STEPS }),
        viewerIsOwner: true,
    };

    const { container } = render(
        <CookingScreen read={read} recipeId="r1" onLeave={vi.fn()} onEdit={vi.fn()} onHome={vi.fn()} />,
        { wrapper: Wrapper },
    );
    await act(async () => {});
    await act(async () => {});
    await settle();

    return { store, container };
}

const press = async (name: string | RegExp): Promise<void> => {
    await settle(() => fireEvent.click(screen.getByRole('button', { name })));
};

const goToRoast = async (): Promise<void> => {
    await press(/^Next step, step 2/u);
};

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(() => {
    vi.useRealTimers();
});

describe('CookingScreen: the timer dock', () => {
    it('draws no dock frame while no timer is live', async () => {
        const { container } = await setup();
        const dockFrame = '.flex.min-w-0.flex-col.gap-2';

        expect(container.querySelector(dockFrame)).toBeNull();

        await goToRoast();
        await press('Time 20 min');

        expect(container.querySelector(dockFrame)).not.toBeNull();
    });

    it('draws a timer’s rows inside the page’s dock, which gives them their side gutter of 16', async () => {
        await setup();
        await goToRoast();
        await press('Time 20 min');
        const dock = document.getElementById(COOKING_FOOT_ID);

        expect(dock?.contains(screen.getByRole('button', { name: /^Pause/u }))).toBe(true);
        expect(dock?.classList.contains('p-[16px]')).toBe(true);
    });

    it('offers no timer on a step with no length', async () => {
        await setup();

        expect(screen.queryByRole('button', { name: /^Time / })).toBeNull();
    });

    it('offers the step length, starts it on a press, and puts focus on its Pause control', async () => {
        await setup();
        await goToRoast();

        await press('Time 20 min');

        const pause = screen.getByRole('button', { name: /^Pause / });

        expect(document.activeElement).toBe(pause);
        expect(screen.queryByRole('button', { name: /^Time / })).toBeNull();
    });

    it('keeps the cook’s place when Pause becomes Resume', async () => {
        await setup();
        await goToRoast();
        await press('Time 20 min');
        await press(/^Pause /);

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Resume / }));
    });

    it('Cancel says so with Undo, returns the offer, and puts focus on the offer, never on Undo', async () => {
        await setup();
        await goToRoast();
        await press('Time 20 min');
        await press(/^Cancel /);

        expect(screen.getByText(/timer cancelled/)).toBeTruthy();
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Time 20 min' }));
        expect(document.activeElement).not.toBe(screen.getByRole('button', { name: 'Undo' }));
    });

    it('Undo brings the timer back with focus on its primary control', async () => {
        await setup();
        await goToRoast();
        await press('Time 20 min');
        await press(/^Cancel /);
        await press('Undo');

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Pause / }));
    });

    it('a ring opens the alarm, and Stop alarm takes the timer away', async () => {
        const { store } = await setup();
        const disconnect = store.connect();
        await goToRoast();
        await press('Time 20 min');
        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });

        // The ring opens the alarm dialog, which holds the Stop that takes the timer away (the dock row sits behind it).
        expect(screen.getByRole('alertdialog')).toBeTruthy();
        expect(screen.getByText('Done')).toBeTruthy();

        await press(/^Stop alarm/);

        expect(store.getSnapshot().timers).toEqual([]);
        disconnect();
    });
});

describe('CookingScreen: a timer that ends on its own (decisions/0138 section 10)', () => {
    const ring = (): void => {
        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });
    };

    const start = async () => {
        const { store } = await setup();
        const disconnect = store.connect();
        await goToRoast();
        await press('Time 20 min');

        return disconnect;
    };

    it('puts focus on Stop alarm when the timer ends while its Pause holds focus', async () => {
        const disconnect = await start();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Pause / }));

        ring();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Stop alarm/ }));
        disconnect();
    });

    it('puts focus on Stop alarm when the timer ends while its Cancel holds focus', async () => {
        const disconnect = await start();
        act(() => {
            screen.getByRole('button', { name: /^Cancel / }).focus();
        });

        ring();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Stop alarm/ }));
        disconnect();
    });

    it('after Cancel, Undo and a ring, the alarm takes focus whatever the cook had focused', async () => {
        const disconnect = await start();
        act(() => {
            screen.getByRole('button', { name: /^Cancel / }).focus();
        });
        await press(/^Cancel /);
        await press('Undo');
        act(() => {
            screen.getByRole('button', { name: /^Back/ }).focus();
        });

        ring();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Stop alarm/ }));
        disconnect();
    });

    it('puts focus on Stop alarm even when focus was on another control', async () => {
        const disconnect = await start();
        act(() => {
            screen.getByRole('button', { name: /^Back/ }).focus();
        });

        ring();

        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Stop alarm/ }));
        disconnect();
    });
});

describe('CookingScreen: Stop on a step', () => {
    it('leaves the focus ring on the offer, not on the page', async () => {
        const { store } = await setup();
        const disconnect = store.connect();
        await goToRoast();
        await press('Time 20 min');
        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });
        act(() => {
            screen.getByRole('button', { name: /^Stop alarm/ }).focus();
        });

        await press(/^Stop alarm/);
        // Radix hands focus back one timer tick after the dialog unmounts.
        act(() => {
            vi.advanceTimersByTime(1);
        });

        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Time 20 min' }));
        disconnect();
    });
});

describe('CookingScreen: focus on Done', () => {
    /** Starts the Roast timer and finishes the recipe, so Done shows with the timer's row in the dock. */
    const timeThenFinish = async (): Promise<void> => {
        await goToRoast();
        await press('Time 20 min');
        await press(/^Next step, step 3/u);
        await press(/^Finish/u);
    };

    const title = () => screen.getByRole('heading', { name: /steps? done/iu });

    it('puts focus on the title when Cancel takes the last row away on Done', async () => {
        await setup();
        await timeThenFinish();
        screen.getByRole('button', { name: /^Cancel / }).focus();

        await press(/^Cancel /);

        expect(document.activeElement).toBe(title());
    });

    it('puts focus on the title when Stop takes the last row away on Done', async () => {
        const { store } = await setup();
        const disconnect = store.connect();
        await timeThenFinish();
        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });
        screen.getByRole('button', { name: /^Stop alarm/ }).focus();

        await press(/^Stop alarm/);
        act(() => {
            vi.advanceTimersByTime(1);
        });

        expect(document.activeElement).toBe(title());
        disconnect();
    });

    it('leaves no request behind: after Cook again step 1 holds focus as it does, and a second Done takes it once', async () => {
        const focused = vi.spyOn(HTMLElement.prototype, 'focus');
        const titleFocuses = (): number =>
            focused.mock.contexts.filter((node) => node instanceof HTMLHeadingElement).length;
        await setup();
        await timeThenFinish();
        await press(/^Cancel /);
        const afterCancel = titleFocuses();
        act(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });
        await press(/^Cook it again/u);

        expect(screen.queryByRole('heading', { name: /steps? done/iu })).toBeNull();
        expect(titleFocuses()).toBe(afterCancel);
        expect(document.activeElement?.id).toBe(COOKING_STEP_FOCUS_ID);

        await goToRoast();
        await press(/^Next step, step 3/u);
        await press(/^Finish/u);

        expect(titleFocuses()).toBe(afterCancel + 1);
        expect(document.activeElement).toBe(title());
        focused.mockRestore();
    });
});
